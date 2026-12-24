// HTTP API for chat clients such as DayzView. Each player's client talks to it directly.
// A room is a city, registered once by the first player to enter it. Players keep one character across cities,
// and play in one room at a time.
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { migrate } from './migrate.ts';
import { seed, stableId } from './seed.ts';
import { tick } from './tick.ts';
import { handleMessage } from './chat.ts';
import { feed } from './events.ts';
import { transaction } from './db.ts';
import { lockWorld } from './engine.ts';

const PROVIDER = 'stumblechat', WORLD = 'stumblechat';
const ROOM = /^[a-z0-9_.-]{1,64}$/;
const USER = /^[a-z0-9_.-]{2,32}$/;
// Long enough to survive a browser slowing down a background tab.
const LEASE_MS = 90_000;

class HttpError extends Error {
  status: number;
  extra: object;
  constructor(status: number, message: string, extra: object = {}) { super(message); this.status = status; this.extra = extra; }
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  let text = '';
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 8192) throw new HttpError(413, 'body too large');
  }
  try {
    const parsed = JSON.parse(text || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch {}
  throw new HttpError(400, 'expected a JSON object');
}

const field = (b: Record<string, unknown>, name: string, max: number): string => {
  const v = b[name];
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new HttpError(400, `bad ${name}`);
  return v.trim();
};

export function createApp(pool: pg.Pool) {
  const worldId = stableId('world', WORLD);
  const presence = new Map<string, { room: string; at: number }>(); // username -> where they are playing

  const live = (user: string) => {
    const p = presence.get(user);
    return p && Date.now() - p.at < LEASE_MS ? p : undefined;
  };

  async function userOf(req: IncomingMessage): Promise<string> {
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    const row = token && (await pool.query('SELECT username FROM player_tokens WHERE provider=$1 AND token_hash=$2', [PROVIDER, sha(token)])).rows[0];
    if (!row) throw new HttpError(401, 'unknown player token');
    return row.username;
  }

  async function claim(req: IncomingMessage) {
    const username = field(await body(req), 'username', 32).toLowerCase();
    if (!USER.test(username) || username === 'guest') throw new HttpError(400, 'bad username');
    const token = randomBytes(32).toString('base64url');
    const r = await pool.query('INSERT INTO player_tokens(provider, username, token_hash) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
      [PROVIDER, username, sha(token)]);
    if (!r.rowCount) throw new HttpError(409, 'that name is already claimed');
    return { token };
  }

  const roomCity = async (room: string): Promise<{ city_id: string; name: string } | undefined> =>
    (await pool.query('SELECT r.city_id, c.name FROM rooms r JOIN cities c ON c.id=r.city_id WHERE r.provider=$1 AND r.room=$2',
      [PROVIDER, room])).rows[0];

  async function register(room: string, name: string) {
    const slug = `room-${room}`;
    await seed(pool, WORLD, slug, name);
    await pool.query('INSERT INTO rooms(provider, room, city_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
      [PROVIDER, room, stableId(worldId, slug)]);
    await tick(pool, worldId); // stock the job board before the first command
  }

  // Bring the character (if any) to this city. A police badge transfers to the local department.
  const moveHere = (user: string, cityId: string) => transaction(pool, async (db) => {
    await lockWorld(db, worldId);
    const c = (await db.query(`SELECT c.id, c.city_id FROM characters c JOIN platform_identities p ON p.account_id=c.account_id
      WHERE p.provider=$1 AND p.provider_user_id=$2 AND c.world_id=$3`, [PROVIDER, user, worldId])).rows[0];
    if (!c) return false;
    if (c.city_id !== cityId) {
      await db.query(`UPDATE characters c SET city_id=d.city_id, district_id=d.id, updated_at=now()
        FROM districts d WHERE c.id=$1 AND d.city_id=$2 AND d.slug='market'`, [c.id, cityId]);
      const badge = (await db.query(`UPDATE police_officers SET status='dismissed' WHERE character_id=$1 AND status='active'`, [c.id])).rowCount;
      if (badge) await db.query(`INSERT INTO police_officers(department_id, character_id) SELECT id, $2 FROM police_departments WHERE city_id=$1
        ON CONFLICT (department_id, character_id) DO UPDATE SET status='active'`, [cityId, c.id]);
    }
    return true;
  });

  async function enter(user: string, room: string, b: Record<string, unknown>) {
    const elsewhere = live(user);
    if (elsewhere && elsewhere.room !== room) throw new HttpError(409, 'playing elsewhere', { room: elsewhere.room });
    let registered = false, city = await roomCity(room);
    if (!city) {
      await register(room, b.city === undefined ? room : field(b, 'city', 40));
      city = await roomCity(room);
      registered = true;
    }
    presence.set(user, { room, at: Date.now() });
    const joined = await moveHere(user, city!.city_id);
    const cursor = (await pool.query('SELECT COALESCE(max(id),0) AS n FROM game_events WHERE world_id=$1', [worldId])).rows[0].n;
    return { city: city!.name, registered, joined, cursor: Number(cursor) };
  }

  // Commands and news are only served to the room the player is in.
  async function here(user: string, room: string) {
    const p = live(user);
    if (p && p.room !== room) throw new HttpError(409, 'playing elsewhere', { room: p.room });
    const city = p && (await roomCity(room));
    if (!city) throw new HttpError(409, 'not in this room');
    p.at = Date.now();
    return city;
  }

  async function route(req: IncomingMessage): Promise<object> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/v1/health') return { ok: true };
    if (req.method === 'POST' && url.pathname === '/v1/players') return claim(req);
    const m = /^\/v1\/rooms\/([^/]+)\/(enter|commands|events|leave)$/.exec(url.pathname);
    if (!m) throw new HttpError(404, 'not found');
    const user = await userOf(req);
    const room = decodeURIComponent(m[1]).toLowerCase(), action = m[2];
    if (!ROOM.test(room)) throw new HttpError(400, 'bad room');
    if (req.method === 'GET' && action === 'events') {
      const city = await here(user, room);
      const after = Number(url.searchParams.get('after') ?? 0);
      if (!Number.isSafeInteger(after) || after < 0) throw new HttpError(400, 'bad cursor');
      return feed(pool, worldId, city.city_id, PROVIDER, user, after);
    }
    if (req.method !== 'POST') throw new HttpError(405, 'method not allowed');
    if (action === 'enter') return enter(user, room, await body(req));
    if (action === 'leave') {
      if (presence.get(user)?.room === room) presence.delete(user);
      return { ok: true };
    }
    if (action === 'commands') {
      const b = await body(req);
      const city = await here(user, room);
      return { reply: await handleMessage(pool, worldId, {
        provider: PROVIDER, userId: user, messageId: field(b, 'messageId', 100), text: field(b, 'text', 200),
      }, { cityId: city.city_id }) };
    }
    throw new HttpError(405, 'method not allowed');
  }

  const server: Server = createServer(async (req, res) => {
    let status = 200, out: object;
    try { out = await route(req); }
    catch (e: any) {
      if (!(e instanceof HttpError)) console.error(e);
      status = e instanceof HttpError ? e.status : 500;
      out = e instanceof HttpError ? { error: e.message, ...e.extra } : { error: 'server error' };
    }
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(out));
  });

  // Heartbeat: the world moves while anyone is playing.
  const beat = async () => {
    if ([...presence.keys()].some(live)) await tick(pool, worldId).catch(console.error);
  };
  return { server, beat };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const pool = new pg.Pool({ database: process.env.PGDATABASE ?? 'city' });
  await migrate(pool);
  const { server, beat } = createApp(pool);
  setInterval(() => void beat(), 30_000);
  const port = Number(process.env.PORT ?? 8787), host = process.env.HOST ?? '127.0.0.1';
  server.listen(port, host, () => console.log(`Engine listening on http://${host}:${port}`));
}
