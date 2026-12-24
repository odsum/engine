import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID as uuid } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { migrate } from '../src/migrate.ts';
import { createApp } from '../src/server.ts';

const name = `server_test_${process.pid}`;
const admin = new pg.Pool({ database: 'postgres' });
let pool: pg.Pool, base: string, app: ReturnType<typeof createApp>;

before(async () => {
  await admin.query(`CREATE DATABASE ${name}`);
  pool = new pg.Pool({ database: name });
  await migrate(pool);
  app = createApp(pool, { botville: 'b'.repeat(32) });
  await new Promise<void>((r) => app.server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});
after(async () => { app.server.close(); app.server.closeAllConnections(); await pool.end(); await admin.query(`DROP DATABASE ${name}`); await admin.end(); });

const call = async (path: string, token: string, payload?: object) => {
  const r = await fetch(base + path, { method: payload ? 'POST' : 'GET', headers: { authorization: `Bearer ${token}` },
    body: payload && JSON.stringify(payload) });
  return { status: r.status, body: await r.json() as any };
};
const claim = async (username: string) => (await call('/v1/players', '', { username })).body.token as string;
const enter = (room: string, t: string, city?: string) => call(`/v1/rooms/${room}/enter`, t, city ? { city } : {});
const say = async (room: string, t: string, text: string) =>
  (await call(`/v1/rooms/${room}/commands`, t, { text, messageId: uuid() })).body.reply?.text as string;
const news = async (room: string, t: string, after: number) => (await call(`/v1/rooms/${room}/events?after=${after}`, t)).body;

test('a room registers once, a player is the same in every city and plays one room at a time', async () => {
  const sam = await claim('Sam'), kim = await claim('kim');
  assert.equal((await call('/v1/players', '', { username: 'SAM' })).status, 409);
  assert.equal((await enter('alpha', 'wrong')).status, 401);

  const first = (await enter('Alpha', sam)).body;
  assert.deepEqual([first.city, first.registered, first.joined], ['alpha', true, false]);
  assert.equal((await enter('alpha', kim, 'Other Name')).body.registered, false);
  assert.match(await say('alpha', sam, '?join Sam'), /Welcome to alpha, Sam/);
  assert.match(await say('alpha', kim, '?join sam'), /taken/);
  await say('alpha', kim, '?join Kim');
  await say('alpha', sam, '?deposit 50');

  const second = await enter('bravo', sam);
  assert.deepEqual([second.status, second.body.room], [409, 'alpha']);
  assert.equal((await call('/v1/rooms/bravo/commands', sam, { text: '?me', messageId: uuid() })).status, 409);

  await call('/v1/rooms/alpha/leave', sam, {});
  const bravo = (await enter('bravo', sam, 'Bravo Bay')).body;
  assert.deepEqual([bravo.city, bravo.registered, bravo.joined], ['Bravo Bay', true, true]);
  assert.match(await say('bravo', sam, '?me'), /Wallet 150 · 🏦 Bank 50/);
  assert.match(await say('bravo', sam, '?map'), /Bravo Bay/);
  assert.doesNotMatch(await say('bravo', sam, '?look'), /Kim/);
  // Every city has its own job board and it works.
  const job = /#(\d+) ☕/.exec(await say('bravo', sam, '?hustle'))![1];
  assert.match(await say('bravo', sam, `?accept ${job}`), /accepted/);

  // City news stays in its city.
  await say('bravo', sam, '?apply courier');
  assert.ok((await news('bravo', sam, bravo.cursor)).events.some((e: any) => /Sam was hired/.test(e.text)));
  assert.ok(!(await news('alpha', kim, first.cursor)).events.some((e: any) => /hired/.test(e.text)));
  await app.beat();
});

test('bot-only players join the shared world, reserve their account and receive scoped news', async () => {
  const token='b'.repeat(32), instance='integration-bot';
  const bot=(action:string, payload:object={})=>call('/v1/rooms/botville/bot/'+action,token,{instance,...payload});
  const host=await claim('operator_account');
  await enter('botville',host);await say('botville',host,'?join Operator');
  const start=await bot('start',{operator:'operator_account'});
  assert.equal(start.status,200);
  assert.equal((await enter('botville',host)).status,409);
  assert.equal((await bot('command',{username:'operator_account',text:'?me',messageId:uuid()})).status,409);
  const joined=await bot('command',{username:'bot_alice',text:'?hustle',messageId:uuid()});
  assert.equal(joined.body.reply.ok,true);
  assert.match(joined.body.reply.text,/Welcome to botville/);
  assert.equal(joined.body.reply.private,false);
  assert.doesNotMatch(joined.body.reply.text,/You have|Wallet|Bank/);
  assert.equal((await call('/v1/players','',{username:'bot_alice'})).status,409);
  const bob=await bot('command',{username:'bot_bob',text:'?join Bot Bob',messageId:uuid()});
  assert.equal(bob.body.reply.ok,true);
  await pool.query(`INSERT INTO game_events(world_id,city_id,actor_character_id,event_type,visibility,payload)
    SELECT c.world_id,c.city_id,c.id,'test.private','character_private','{"text":"Private to Alice"}'::jsonb
    FROM characters c JOIN platform_identities p ON p.account_id=c.account_id
    WHERE p.provider='stumblechat' AND p.provider_user_id='bot_alice'`);
  const result=await bot('events',{after:start.body.cursor,online:['bot_alice','bot_bob']});
  assert.ok(result.body.events.some((e:any)=>e.room && /bot_alice arrived/.test(e.text)));
  const personal=result.body.events.find((e:any)=>e.type==='test.private');
  assert.deepEqual(personal.to,['bot_alice']);
  assert.equal(personal.room,false);
  const dashboard=await call('/v1/rooms/botville/bot/dashboard',token);
  assert.equal(dashboard.status,200);assert.equal(dashboard.body.relay.operator,'operator_account');
  assert.ok(dashboard.body.players.some((p:any)=>p.name==='bot_alice'));
  assert.ok(!dashboard.body.players.some((p:any)=>p.name==='Operator'));
  assert.ok(!JSON.stringify(dashboard.body).includes('Private to Alice'));
  assert.equal((await bot('stop')).status,200);
  assert.equal((await enter('botville',host)).body.joined,true);
  assert.match(await say('botville',host,'?me'),/Operator/);
});
