import { panelState,roomLevels,commandDirectory } from './panel-state.ts';
import { loadCatalog } from './catalog.ts';
import { wireCommand } from './command-text.ts';
// HTTP API for chat clients such as DayzView. Each player's client talks to it directly.
// A room is a city, registered once by the first player to enter it. Players keep one character across cities,
// and play in one room at a time.
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import pg from 'pg';
import { migrate } from './migrate.ts';
import { seed, stableId } from './seed.ts';
import { tick } from './tick.ts';
import { handleMessage,sessionNick,syncNickname } from './chat.ts';
import { feed, botFeed, cityNews } from './events.ts';
import { transaction } from './db.ts';
import { lockWorld } from './engine.ts';
import { COMMANDS, parse, commandSuggestions, usage } from './commands.ts';
import { dashboardSnapshot } from './dashboard.ts';
import { normalizeBotKeys } from './bot-keys.ts';
import { canUsePublicTransport, relayReply, onboardingText } from './relay-policy.ts';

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

export function createApp(pool: pg.Pool, providedBotKeys: Record<string, string> = {}) {
  const botKeys=normalizeBotKeys(providedBotKeys);
  // Separate, room-scoped credentials; never use player tokens as relay credentials.
  const relays = new Map<string, { id: string; operator: string; at: number; last: number; count: number; commandTimes: number[]; users: Map<string, number>; naming:Map<string,number>; roster?:Set<string>; rosterAt?:number }>();
  const dashboardCalls=new Map<string,number[]>();
  const worldId = stableId('world', WORLD);
  const presence = new Map<string, { room: string; at: number; direct:boolean }>(); // username -> where they are playing

  const live = (user: string) => {
    const p = presence.get(user);
    return p && Date.now() - p.at < LEASE_MS ? p : undefined;
  };

  const activeOperators = () => new Set([...relays.values()].filter(r=>Date.now()-r.at<LEASE_MS).map(r=>r.operator));
  const assertPlayer = (user:string) => {
    if(activeOperators().has(user)) throw new HttpError(409,'account is hosting a room; stop bot mode to play');
  };

  // A hosting account retains its saved character but is not a current contestant.
  async function rankingOptions(text:string){
    const operators=[...activeOperators()];
    if(!operators.length||!/^\?(?:ranks|leaderboard|career|election|vote)(?:\s|$)/i.test(text))return {};
    const r=await pool.query('SELECT account_id FROM platform_identities WHERE provider=$1 AND provider_user_id=ANY($2)',[PROVIDER,operators]);
    return {excludedAccounts:r.rows.map(x=>x.account_id)};
  }

  async function gameplayOptions(room:string,text:string){
    const normal=await rankingOptions(text);
    let action:string;try{action=parse(text).command.name;}catch{return normal;}
    if(!['heist.target','heist.house','heist.business'].includes(action))return normal;
    const operators=activeOperators(),lease=relays.get(room);
    const online=new Set([...presence.keys()].filter(u=>live(u)?.room===room&&live(u)?.direct));
    // The signed-in operator supplies the native roster (levels only; not private-event recipients).
    if(lease&&Date.now()-lease.at<LEASE_MS&&Date.now()-(lease.rosterAt??0)<LEASE_MS){
      for(const user of lease.roster??[])online.add(user);
    }
    for(const u of operators)online.delete(u);
    const users=[...new Set([...online,...operators])];
    const found=users.length?(await pool.query('SELECT account_id,provider_user_id FROM platform_identities WHERE provider=$1 AND provider_user_id=ANY($2::text[])',[PROVIDER,users])).rows:[];
    return {onlineAccounts:found.filter(r=>online.has(r.provider_user_id)).map(r=>r.account_id),excludedAccounts:found.filter(r=>operators.has(r.provider_user_id)).map(r=>r.account_id)};
  }

  async function userOf(req: IncomingMessage): Promise<string> {
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    const row = token && (await pool.query('SELECT username FROM player_tokens WHERE provider=$1 AND token_hash=$2', [PROVIDER, sha(token)])).rows[0];
    if (!row) throw new HttpError(401, 'unknown player token');
    return row.username;
  }

  async function claim(req: IncomingMessage) {
    const b=await body(req);
    const username = field(b, 'username', 32).toLowerCase();
    if (!USER.test(username) || username === 'guest') throw new HttpError(400, 'bad username');
    const token = randomBytes(32).toString('base64url');
    if(b.claimCode!==undefined){
      if(typeof b.claimCode!=='string'||!(/^[a-f0-9]{32}$/i.test(b.claimCode)))throw new HttpError(400,'invalid link code');
      const linked=await pool.query(`UPDATE player_tokens SET token_hash=$3,relay_reserved=false,claim_code_hash=NULL,claim_code_expires_at=NULL
        WHERE provider=$1 AND username=$2 AND relay_reserved AND claim_code_hash=$4 AND claim_code_expires_at>now()`,[PROVIDER,username,sha(token),sha(b.claimCode.toLowerCase())]);
      if(!linked.rowCount)throw new HttpError(409,'link code invalid or expired');
      return {token};
    }
    const r = await pool.query('INSERT INTO player_tokens(provider, username, token_hash) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
      [PROVIDER, username, sha(token)]);
    if (!r.rowCount) throw new HttpError(409, 'that name is already claimed');
    return { token };
  }

  const roomCity = async (room: string): Promise<{ city_id: string; name: string } | undefined> =>
    (await pool.query('SELECT r.city_id, COALESCE(c.display_alias,c.name) AS name FROM rooms r JOIN cities c ON c.id=r.city_id WHERE r.provider=$1 AND r.room=$2',
      [PROVIDER, room])).rows[0];

  async function register(room: string, name: string) {
    const slug = `room-${room}`;
    await seed(pool, WORLD, slug, name);
    await pool.query('INSERT INTO rooms(provider, room, city_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
      [PROVIDER, room, stableId(worldId, slug)]);
    await tick(pool, worldId,{simulateNpc:false}); // stock the job board before the first command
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

  async function enter(user: string, room: string, b: Record<string, unknown>,viaRelay=false) {
    assertPlayer(user);
    const elsewhere = live(user);
    if (elsewhere && elsewhere.room !== room) throw new HttpError(409, 'playing elsewhere', { room: elsewhere.room });
    let registered = false, city = await roomCity(room);
    if (!city) {
      await register(room, b.city === undefined ? room : field(b, 'city', 40));
      city = await roomCity(room);
      registered = true;
    }
    assertPlayer(user);
    presence.set(user, { room, at: Date.now(),direct:!viaRelay||!!(elsewhere?.room===room&&elsewhere.direct) });
    const joined = await moveHere(user, city!.city_id);
    const cursor = (await pool.query('SELECT COALESCE(max(id),0) AS n FROM game_events WHERE world_id=$1', [worldId])).rows[0].n;
    return { city: city!.name, registered, joined, cursor: Number(cursor) };
  }

  // Commands and news are only served to the room the player is in.
  async function here(user: string, room: string,viaRelay=false) {
    assertPlayer(user);
    const p = live(user);
    if (p && p.room !== room) throw new HttpError(409, 'playing elsewhere', { room: p.room });
    const city = p && (await roomCity(room));
    if (!city) throw new HttpError(409, 'not in this room');
    p.at = Date.now();if(!viaRelay)p.direct=true;
    return city;
  }

  // A cam may belong to a registered player who hasn't issued a recent command.
  // Accept the visible room roster as public camera HUD lookup keys, never private feed recipients.
  const levels=(room:string,cityId:string,visible:unknown[]=[])=>{
    const users=[...new Set([...presence.keys()].filter(u=>live(u)?.room===room).concat(
      visible.slice(0,100).filter((u):u is string=>typeof u==='string'&&USER.test(u.toLowerCase())).map(u=>u.toLowerCase())))]
      .filter(u=>!activeOperators().has(u)&&u!=='guest');
    return roomLevels(pool,worldId,cityId,PROVIDER,users);
  };

  async function readDashboard(room:string){
    const t=Date.now(), hits=(dashboardCalls.get(room)??[]).filter(n=>t-n<60000);
    if(hits.length>=20)throw new HttpError(429,'dashboard refresh limit');
    hits.push(t);dashboardCalls.set(room,hits);
    const city=await roomCity(room);
    const lease=relays.get(room);
    const hosting=!!lease && Date.now()-lease.at<LEASE_MS;
    const relay={active:hosting,operator:hosting?lease!.operator:null,lastSeenAt:hosting?lease!.at:null,
      commandsLastMinute:hosting?lease!.commandTimes.filter(t=>Date.now()-t<60000).length:0};
    if(!city)return {registered:false,room,relay};
    const active=new Set([...presence.keys()].filter(u=>live(u)?.room===room));
    return {registered:true,room,relay,...await dashboardSnapshot(pool,{worldId,cityId:city.city_id,provider:PROVIDER,
      active,operators:activeOperators()})};
  }

  async function relay(req: IncomingMessage, room: string, action: string) {
    const key = Object.hasOwn(botKeys, room) ? botKeys[room] : undefined;
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    if (typeof key !== 'string' || key.length < 32 || !token ||
        !timingSafeEqual(Buffer.from(sha(key)), Buffer.from(sha(token)))) throw new HttpError(401, 'invalid room bot key');
    // The host dashboard is a separate read-only operation; it neither starts nor renews a bot lease
    // and never enters a player, executes a command, reads private events or returns a player token.
    if(action==='dashboard') {
      if(req.method!=='GET'&&req.method!=='POST')throw new HttpError(405,'method not allowed');
      // Use the same authenticated POST transport as the live relay, while keeping GET compatibility.
      if(req.method==='POST')await body(req);
      return readDashboard(room);
    }
    if(action==='city-alias'){
      if(req.method!=='POST')throw new HttpError(405,'method not allowed');
      const b=await body(req),name=field(b,'name',48).trim();
      if(!name||/[\x00-\x1f\x7f]/.test(name))throw new HttpError(400,'invalid city alias');
      const city=await roomCity(room);if(!city)throw new HttpError(404,'room not registered');
      await pool.query('UPDATE cities SET display_alias=$2 WHERE id=$1',[city.city_id,name]);return {name};
    }
    if(action==='authenticate'){
      if(req.method!=='POST')throw new HttpError(405,'method not allowed');
      await body(req);
      return {authenticated:true,room};
    }
    if (req.method !== 'POST') throw new HttpError(405, 'method not allowed');
    const b = await body(req), id = field(b, 'instance', 100);
    const now = Date.now();
    let lease = relays.get(room);
    // Live dashboards use the already-established relay session. No event cursor, PMs or lease mutations.
    if(action==='events'&&b.dashboardOnly===true){
      if(!lease||lease.id!==id||now-lease.at>=LEASE_MS)throw new HttpError(409,'start bot first');
      return readDashboard(room);
    }
    if (lease && now - lease.at < LEASE_MS && lease.id !== id) throw new HttpError(409, 'another bot is active');
    if (action === 'stop') {
      if (lease?.id === id) relays.delete(room);
      return { ok: true };
    }
    if (!lease || lease.id !== id || now - lease.at >= LEASE_MS) {
      if (action !== 'start') throw new HttpError(409, 'start bot first');
      const operator=field(b,'operator',32).toLowerCase();
      if(!USER.test(operator)||operator==='guest')throw new HttpError(400,'bad operator account');
      if(activeOperators().has(operator))throw new HttpError(409,'operator is hosting another room');
      lease = { id, operator, at: now, last: now, count: 0, commandTimes: [], users: new Map(), naming:new Map() };
      relays.set(room, lease);
      // Hosting is a role, not a character. Keep the character, release its game presence.
      presence.delete(operator);
    }
    lease.at = now;
    if (now - lease.last >= 60_000) { lease.last = now; lease.count = 0; }
    if (++lease.count > 60) throw new HttpError(429, 'bot rate limit');
    let city = await roomCity(room);
    if (action === 'start') {
      if(field(b,'operator',32).toLowerCase()!==lease.operator)throw new HttpError(409,'stop bot before changing operator');
      if (!city) { await register(room, room); city = await roomCity(room); }
      const cursor = (await pool.query('SELECT COALESCE(max(id),0) AS n FROM game_events WHERE world_id=$1', [worldId])).rows[0].n;
      return { cursor: Number(cursor), city: city!.name };
    }
    if (!city) throw new HttpError(409, 'start bot first');
    if (action === 'events') {
      if (!Number.isSafeInteger(b.after) || Number(b.after) < 0 || !Array.isArray(b.online) || b.online.length > 100)
        throw new HttpError(400, 'bad event request');
      if(Array.isArray(b.levelUsers)){lease.roster=new Set(b.levelUsers.slice(0,100).filter((u):u is string=>typeof u==='string'&&USER.test(u.toLowerCase())).map(u=>u.toLowerCase()));lease.rosterAt=now;}
      if(Array.isArray(b.roster)){
        const roster=b.roster.slice(0,100).flatMap((u:any)=>typeof u?.username==='string'&&USER.test(u.username)&&sessionNick(u.nickname)?[{username:u.username,nick:sessionNick(u.nickname)}]:[]);
        if(roster.length)await pool.query(`UPDATE characters c SET session_nick=r.nick FROM platform_identities p JOIN jsonb_to_recordset($3::jsonb) AS r(username text,nick text) ON p.provider_user_id=r.username WHERE c.account_id=p.account_id AND c.world_id=$1 AND c.city_id=$2 AND p.provider=$4 AND c.status<>'deleted' AND c.session_nick IS DISTINCT FROM r.nick`,[worldId,city.city_id,JSON.stringify(roster),PROVIDER]);
      }
      const online = b.online.filter((u): u is string => typeof u === 'string' && USER.test(u) && u !== 'guest' && !activeOperators().has(u.toLowerCase()));
      return {...await botFeed(pool, worldId, city.city_id, PROVIDER, Number(b.after), online, {publicOnly:true, news:b.news!==false,homeAlerts:b.homeAlerts===true}),players:await levels(room,city.city_id,Array.isArray(b.levelUsers)?b.levelUsers:[])};
    }
    const user = field(b, 'username', 32).toLowerCase();
    const text = field(b, 'text', 200), messageId = field(b, 'messageId', 100);
    if (!USER.test(user) || user === 'guest' || !/^\?[a-z][a-z0-9_-]{0,29}(?:\s|$)/i.test(text))
      throw new HttpError(400, 'invalid bot command or account');
    assertPlayer(user);
    const publicOnly=b.publicOnly===true;
    lease.commandTimes = lease.commandTimes.filter(t => now - t < 60_000);
    for (const [u,t] of lease.users) if (now - t >= 4000) lease.users.delete(u);
    for(const [u,t] of lease.naming)if(now-t>120000)lease.naming.delete(u);
    const namedJoin=/^\?(?:join|hustle)(?:\s|$)/i.test(text);
    const namingFollowup=namedJoin&&lease.naming.has(user);
    if (lease.commandTimes.length >= 12 || lease.users.has(user)&&!namingFollowup) throw new HttpError(429, 'slow down');
    if(namingFollowup)lease.naming.delete(user);
    lease.commandTimes.push(now);
    lease.users.set(user, now);
    const issueLink=async()=>{
      const code=randomBytes(16).toString('hex');
      const r=await pool.query(`UPDATE player_tokens SET claim_code_hash=$3,claim_code_expires_at=now()+interval '30 minutes'
        WHERE provider=$1 AND username=$2 AND relay_reserved`,[PROVIDER,user,sha(code)]);
      return r.rowCount?code:null;
    };
    if(/^\?link$/i.test(text)){
      if(publicOnly)throw new HttpError(400,'private replies unavailable');
      const code=await issueLink();
      return {reply:{text:code?'DAYZVIEW link code (30 min): '+code+' · Paste in extension Game server settings.':'No unlinked bot account. If you already linked, use your existing extension.',private:true,action:'player.link',ok:!!code}};
    }
    // First join or hustle creates an account; other commands show onboarding.
    // Check before reserving credentials or creating presence.
    const joining=/^\?join(?:\s|$)/i.test(text);
    const joiningHustle=/^\?hustle(?:\s+list)?$/i.test(text);
    if(!joining&&!joiningHustle){
      const existing=(await pool.query(`SELECT 1 FROM characters c JOIN platform_identities p ON p.account_id=c.account_id
        WHERE p.provider=$1 AND p.provider_user_id=$2 AND c.world_id=$3 AND c.status<>'deleted'`,[PROVIDER,user,worldId])).rows[0];
      if(!existing){
        lease.naming.set(user,now);
        let hint='';try{parse(text);}catch{hint='\nTry after joining: '+commandSuggestions(text)[0];}
        return {reply:{text:onboardingText+hint,private:!publicOnly&&/^\?help(?:\s|$)/i.test(text),action:'player.join',ok:false}};
      }
    }
    if(!joining){
      try{parse(text);}catch(e:any){
        if(e?.code==='INVALID_ARGUMENT'||e?.code==='INVALID_COMMAND'){
          return {reply:{text:(e.code==='INVALID_COMMAND'?'❓ Unknown command. Try:':'⚠️ Usage:')+'\n'+commandSuggestions(text).join('\n'),private:!publicOnly,action:'help.unknown',ok:false}};
        }
        throw e;
      }
    }
    if(publicOnly&&!canUsePublicTransport(text)){
      if(/^\?help(?:\s|$)/i.test(text))return {reply:{text:'🎮 '+wireCommand('join')+' · '+wireCommand('hustle')+' · '+wireCommand('jobs')+' · '+wireCommand('map')+'. Personal details require PMs.',private:false,action:'help.get',ok:true}};
      throw new HttpError(400,'private replies unavailable');
    }
    if (/^\?help(?:\s+full)?$/i.test(text)) {
      const full=/\sfull$/i.test(text);
      const commands=full?[wireCommand('join'),...COMMANDS.map(c=>usage(c))]:
        ['join','map','go <district>','hustle','gig <id>','jobs','apply <job>','work','me','bank','gear','academy','properties','home <id>','home status','vault','heist <target>','hospital','court','help full'].map(wireCommand);
      return {reply:{text:['📖 Commands',...commands].join('\n'),private:true,action:'help.get',ok:true}};
    }
    // Reserve bot-created usernames so an unauthenticated /players claim cannot take them.
    // Existing directly claimed players keep their token; bot relay is a trusted room operator.
    await pool.query('INSERT INTO player_tokens(provider, username, token_hash,relay_reserved) VALUES ($1,$2,$3,true) ON CONFLICT DO NOTHING',
      [PROVIDER, user, sha(randomBytes(32).toString('base64url'))]);
    if (live(user)?.room !== room) await enter(user, room, {},true);
    const seat = await here(user, room,true);
    const message = { provider: PROVIDER, userId: user, messageId: stableId('relay', room, user, messageId), text,nickname:sessionNick(b.nickname)??undefined };
    const reply = await handleMessage(pool, worldId, message, { cityId: seat.city_id,...await gameplayOptions(room,message.text) });
    if(reply?.welcome&&!publicOnly){
      const code=await issueLink();
      if(code)reply.welcome+='\nDAYZVIEW link code (30 min): '+code+' · Paste in extension Game server settings. [[link]] renews it.';
    }
    // Use the authoritative channel policy, not the general presentation's private flag.
    return { reply:relayReply(reply,seat.name,publicOnly) };
  }

  async function route(req: IncomingMessage): Promise<object> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/v1/health') return { ok: true };
    if (req.method === 'POST' && url.pathname === '/v1/players') return claim(req);
    const bot = /^\/v1\/rooms\/([^/]+)\/bot\/(start|command|events|stop|dashboard|authenticate|city-alias)$/.exec(url.pathname);
    if (bot) {
      const room = decodeURIComponent(bot[1]).toLowerCase();
      if (!ROOM.test(room)) throw new HttpError(400, 'bad room');
      return relay(req, room, bot[2]);
    }
    const m = /^\/v1\/rooms\/([^/]+)\/(enter|commands|events|leave|catalog|panel-state)$/.exec(url.pathname);
    if (!m) throw new HttpError(404, 'not found');
    const user = await userOf(req);
    const room = decodeURIComponent(m[1]).toLowerCase(), action = m[2];
    if (!ROOM.test(room)) throw new HttpError(400, 'bad room');
    if(action!=='leave')assertPlayer(user);
    if (req.method === 'GET' && action === 'catalog') {
      const city=await here(user,room);
      return {catalog:await loadCatalog(pool,worldId,city.city_id),commands:commandDirectory()};
    }
    if(req.method==='GET'&&action==='panel-state'){
      const city=await here(user,room);
      return transaction(pool,async db=>{
        await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        return panelState(db,worldId,city.city_id,PROVIDER,user);
      });
    }
    if (req.method === 'GET' && action === 'events') {
      const city = await here(user, room);
      const headlines=url.searchParams.get('cityNews')==='1';
      if(!headlines)await syncNickname(pool,worldId,PROVIDER,user,url.searchParams.get('nickname'));
      const after = Number(url.searchParams.get('after') ?? 0);
      if (!Number.isSafeInteger(after) || after < 0) throw new HttpError(400, 'bad cursor');
      if(headlines)return cityNews(pool,worldId,city.city_id,after);
      return {...await feed(pool, worldId, city.city_id, PROVIDER, user, after),players:await levels(room,city.city_id,url.searchParams.getAll('levelUser'))};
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
      const text=field(b,'text',200);
      return { reply: await handleMessage(pool, worldId, {
        provider: PROVIDER, userId: user, messageId: field(b, 'messageId', 100), text,nickname:sessionNick(b.nickname)??undefined,
      }, { cityId: city.city_id,...await gameplayOptions(room,text) }) };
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
    const operators=activeOperators();
    const players=[...presence.keys()].filter(u=>live(u)&&!operators.has(u));
    const rooms=new Set(players.map(u=>live(u)!.room));
    for(const [room,relay] of relays)if(Date.now()-relay.at<LEASE_MS)rooms.add(room);
    if(!rooms.size)return;
    try{
      const [accounts,cities]=await Promise.all([
        pool.query('SELECT account_id FROM platform_identities WHERE provider=$1 AND provider_user_id=ANY($2)',[PROVIDER,players]),
        pool.query('SELECT DISTINCT city_id FROM rooms WHERE provider=$1 AND room=ANY($2)',[PROVIDER,[...rooms]])
      ]);
      await tick(pool,worldId,{activeAccountIds:accounts.rows.map(r=>r.account_id),activeCityIds:cities.rows.map(r=>r.city_id)});
    }catch(e){console.error(e);}

  };
  return { server, beat };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // npm run serve must honor the project's .env even when the invoking shell has no exported keys.
  const envFile=fileURLToPath(new URL('../.env',import.meta.url));
  if(existsSync(envFile))process.loadEnvFile(envFile);
  const botKeys=normalizeBotKeys(JSON.parse(process.env.BOT_ROOM_KEYS ?? '{}'));
  console.log('Configured bot rooms: '+(Object.keys(botKeys).join(', ')||'(none)'));
  const pool = new pg.Pool({ database: process.env.PGDATABASE ?? 'city' });
  await migrate(pool);
  const { server, beat } = createApp(pool,botKeys);
  setInterval(() => void beat(), 30_000);
  const port = Number(process.env.PORT ?? 8787), host = process.env.HOST ?? '127.0.0.1';
  server.listen(port, host, () => console.log(`Engine listening on http://${host}:${port}`));
}
