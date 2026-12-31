import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { randomUUID as uuid } from 'node:crypto';
import pg from 'pg';
import { seed, stableId } from '../src/seed.ts';
import { tick } from '../src/tick.ts';
import { handleMessage } from '../src/chat.ts';
import { execute } from '../src/engine.ts';
import { deliverEvents, type Delivery } from '../src/events.ts';
import { COMMANDS } from '../src/commands.ts';
import { MISSIONS } from '../src/content.ts';

const name = `engine_test_${process.pid}`;
const admin = new pg.Pool({ database: 'postgres' });
let pool: pg.Pool, world: string;
const q = async (sql: string, a: unknown[] = []) => (await pool.query(sql, a)).rows;
const win = () => 0, lose = () => 0.999;

const say = async (user: string, text: string, rng?: () => number, messageId = uuid()) =>
  (await handleMessage(pool, world, { provider: 'test', userId: user, messageId, text }, { rng }))!.text;
const ok = async (user: string, text: string, expect: RegExp, rng?: () => number) => assert.match(await say(user, text, rng), expect, `${user} ${text}`);
const idOf = async (n: string) => (await q('SELECT id FROM characters WHERE world_id=$1 AND name=$2', [world, n]))[0].id;
const set = async (n: string, column: string, value: unknown) => q(`UPDATE characters SET ${column}=$2 WHERE id=$1`, [await idOf(n), value]);
const at = async (n: string, slug: string) => set(n, 'district_id', (await q('SELECT id FROM districts WHERE world_id=$1 AND slug=$2', [world, slug]))[0].id);
const rest = () => q('DELETE FROM cooldowns');
const money = async (n: string) => (await q(`SELECT COALESCE(SUM(e.amount_minor),0)::int AS b FROM transaction_entries e
  JOIN ledger_accounts a ON a.id=e.ledger_account_id WHERE a.account_code=$1`, [`wallet:${await idOf(n)}`]))[0].b;
const fund = async (n: string, amount: number) => q(`SELECT post_ledger_transaction($1,gen_random_uuid(),'test.fund','test',
  jsonb_build_array(jsonb_build_object('ledger_account_id',(SELECT id FROM ledger_accounts WHERE account_code='system:starting_cash'),'amount_minor',-$3::int),
    jsonb_build_object('ledger_account_id',(SELECT id FROM ledger_accounts WHERE account_code=$2),'amount_minor',$3::int)))`, [world, `wallet:${await idOf(n)}`, amount]);
const code = async (title: string) => {
  // District boards rotate. Advance at most a few offer windows when a specific
  // template is needed by an integration test; never bypass the real stock cap.
  for(let i=0;i<5;i++){
    const row=(await q(`SELECT m.code FROM hustle_missions m JOIN hustle_templates t ON t.id=m.template_id
      WHERE m.status='available' AND t.title_template=$1 ORDER BY m.code LIMIT 1`,[title]))[0];
    if(row)return row.code;
    await q("UPDATE hustle_missions SET expires_at=now() WHERE status='available'");
    await tick(pool,world,{rng:lose,simulateNpc:false});
  }
  throw new Error('Gig did not rotate onto board: '+title);
};

before(async () => {
  await admin.query(`CREATE DATABASE ${name}`);
  pool = new pg.Pool({ database: name });
  for (const f of readdirSync(new URL('../db/', import.meta.url)).sort())
    await pool.query(readFileSync(new URL(`../db/${f}`, import.meta.url), 'utf8'));
  world = await seed(pool);
  await q(`UPDATE worlds SET config='{"rateLimitMax":100000}' WHERE id=$1`, [world]);
  await tick(pool, world, { rng: lose });
  await ok('alice', '?join Alice', /Welcome/);
  await ok('bob', '?join Bob', /Welcome/);
});
after(async () => { try { if(pool){await pool.end(); await admin.query(`DROP DATABASE ${name}`);} } finally {await admin.end();} });

test('seeding and ticking twice changes nothing', async () => {
  const count = async () => (await q(`SELECT (SELECT count(*) FROM characters)::int AS c, (SELECT count(*) FROM hustle_missions)::int AS m`))[0];
  const first = await count();
  await seed(pool); await tick(pool, world, { rng: lose });
  assert.deepEqual(await count(), first);
  assert.equal(first.m, 11); // Three in each of three districts, two downtown.
});

test('gig boards cap available offers per actual NPC district and travel reveals local gigs',async()=>{
  const groups=await q(`SELECT d.slug,count(*)::int AS n,count(DISTINCT m.template_id)::int AS unique_templates FROM hustle_missions m
    JOIN hustle_templates t ON t.id=m.template_id JOIN characters c ON c.city_id=m.city_id AND c.name=t.config->>'boss'
    JOIN player_accounts a ON a.id=c.account_id AND a.is_npc JOIN districts d ON d.id=c.district_id
    WHERE m.status='available' GROUP BY d.slug ORDER BY d.slug`);
  assert.equal(groups.length,4);
  assert.ok(groups.every(g=>g.n>=2&&g.n<=3&&g.n===g.unique_templates));
  const board=await say('alice','?hustle');
  assert.match(board,/Gigs · Little Italy/);assert.match(board,/go downtown/);
  assert.doesNotMatch(board,/#\d+ Downtown Dispatch/);
  await ok('alice','?go downtown',/Downtown/);await ok('alice','?hustle',/Downtown Dispatch/);
  await rest();await ok('alice','?go market',/Little Italy/);
  await rest(); // don't leave travel cooldown in the next scenario
});

test('grower migration backfills existing city seed stock using stable IDs', async () => {
  await q(`DELETE FROM business_inventory WHERE item_id IN (SELECT id FROM items WHERE item_key='seeds')`);
  await q(`DELETE FROM items WHERE item_key='seeds'`);
  await pool.query(readFileSync(new URL('../db/006_grower_skills.sql',import.meta.url),'utf8'));
  await pool.query(readFileSync(new URL('../db/014_database_catalog.sql',import.meta.url),'utf8'));
  const item=(await q(`SELECT id FROM items WHERE world_id=$1 AND item_key='seeds'`,[world]))[0];
  assert.equal(item.id,stableId(world,'item','seeds'));
  assert.equal((await q('SELECT quantity FROM business_inventory WHERE item_id=$1',[item.id]))[0].quantity,20);
  await seed(pool);
  assert.equal((await q('SELECT count(*)::int AS n FROM business_inventory WHERE item_id=$1',[item.id]))[0].n,1);
});

test('parsing, errors, help and NPC accounts', async () => {
  await ok('alice', '?dance', /Unknown/);
  await ok('alice', '?lookx', /Unknown/);
  await ok('alice', '?deposit lots', /Usage:/);
  await ok('alice', '?me extra', /Usage:/);
  await ok('bob', '?join Other', /already/);
  await ok('carol', '?join alice', /taken/);
  await ok('carol', '?me', /join/);
  await ok('alice', '?help', /\?gig/);
  await ok('alice', '?help full', /\?heist plan/);
  assert.equal(await handleMessage(pool, world, { provider: 'test', userId: 'alice', messageId: uuid(), text: 'hello all' }), null);
  const npc = stableId(world, 'npc-account', 'Vince "The Wrench"');
  const r = await execute(pool, { accountId: npc, worldId: world, input: '?me' });
  assert.equal(!r.success && r.error.code, 'UNAUTHORIZED');
  assert.ok(COMMANDS.length > 30);
});

test('mission loop: accept, travel, buy, travel, deliver once', async () => {
  const m = await code('Morning Sit-Down');
  await ok('alice', `?accept ${m}`, /accepted/);
  await ok('alice', '?shop', /Espresso/);
  await ok('alice', '?buy coffee 3', /Bought 3/);
  await ok('alice', `?deliver ${m}`, /not at the delivery/);
  await ok('alice', '?travel downtown', /Downtown/);
  const message = uuid(), before = await money('Alice');
  const [a, b] = await Promise.all([1, 2].map(() => say('alice', `?deliver ${m}`, undefined, message)));
  assert.equal(a, b);
  assert.equal((await money('Alice')) - before, 90);
  await ok('alice', `?deliver ${m}`, /Already/);
});

test('shops, items, bank and jobs', async () => {
  await rest(); await ok('alice', '?go market', /Little Italy/);
  await ok('alice', '?buy medkit', /Trauma Kit/);
  await ok('alice', '?pawn medkit', /Sold/);
  await ok('alice', '?buy Dead Drop Parcel', /Not sold/);
  await ok('alice', '?deposit 100', /Deposited/);
  await ok('alice', '?withdraw 9999', /Not enough/);
  await ok('alice', '?apply police', /level is too low/);
  await ok('alice', '?apply courier', /Courier/);
  await ok('alice', '?work', /Shift done/);
  await ok('alice', '?work', /wait/);
  await ok('alice', '?quit', /quit/);
});

test('crime, police player, arrest, jail and bail', async () => {
  await set('Bob', 'level', 3);
  await ok('bob', '?apply police', /Cop/);
  await ok('bob', '?mug Alice', /Police cannot/);
  await ok('alice', '?cases', /not allowed/);
  await ok('alice', '?mug Bob', /You got/, win);
  await ok('bob', '?cases', /Alice/);
  const k = (await q(`SELECT k.code FROM police_cases k JOIN police_case_suspects s ON s.case_id=k.id WHERE s.character_id=$1`, [await idOf('Alice')]))[0].code;
  await ok('bob', '?arrest Alice', /Not enough evidence/);
  await ok('bob', `?investigate ${k}`, /\?arrest/, lose);
  await ok('bob', '?arrest Alice', /Arrested Alice/);
  await ok('alice', '?travel docks', /in jail/);
  await ok('alice', '?me', /in jail/);
  await q(`INSERT INTO cooldowns(character_id, action_key, available_at) VALUES ($1,'x',now())`, [await idOf('Alice')]);
  await ok('alice', '?bail', /Bail paid|Not enough money/);
  await q(`UPDATE jail_records SET started_at=now()-interval '1 hour', release_at=now()-interval '1 second' WHERE status='incarcerated'`);
  await tick(pool, world, { rng: lose });
  await ok('alice', '?me', /👤 Alice\n/);
  await ok('bob', '?quit', /quit/);
});

test('fight and steal', async () => {
  await rest(); await at('Alice', 'docks');
  await ok('alice', '?fight slick eddie', /You beat|won/, win);
  await rest(); await ok('alice', '?steal', /pocketed/, win);
});

test('crew and heist pay the whole take exactly once', async () => {
  await rest();
  await ok('alice', '?crew create Night Owls', /Not enough/);
  await fund('Alice', 100); await fund('Bob', 100);
  await q(`UPDATE worlds SET config=config||'{"crewCreateCost":10}' WHERE id=$1`, [world]);
  await ok('alice', '?crew create Night Owls', /founded/);
  await ok('bob', '?crew join Night Owls', /No invite/);
  await ok('alice', '?crew invite Bob', /Invited/);
  await ok('bob', '?crew join night owls', /Welcome/);
  await ok('bob', '?crew withdraw 1', /not allowed/);
  await ok('bob', '?crew donate 5', /Donated/);
  await ok('alice', '?crew', /Night Owls · 💰 5/);
  await at('Alice', 'downtown'); await at('Bob', 'downtown');
  const before = (await money('Alice')) + (await money('Bob'));
  await ok('alice', '?heist plan', /planned/);
  await ok('bob', '?heist join', /Crew of 2/);
  await ok('bob', '?heist go', /not allowed/);
  await ok('alice', '?heist go', /SUCCESS · take 600/, win);
  assert.equal((await money('Alice')) + (await money('Bob')) - before, 600);
  await ok('alice', '?heist go', /No job/);
  await ok('alice', '?heist plan', /wait/);
  await ok('alice', '?me', /⭐⭐⭐/);
  await ok('bob', '?crew leave', /left/);
  await ok('alice', '?crew leave', /left/);
});

test('NPCs commit crimes but closed cases no longer justify a patrol arrest', async () => {
  await q(`UPDATE police_cases SET status='closed'`);
  await q('UPDATE cities SET npc_next_at=NULL');
  const aliceAccount=(await q('SELECT account_id FROM characters WHERE id=$1',[await idOf('Alice')]))[0].account_id;
  await tick(pool, world, { rng: win, activeAccountIds:[aliceAccount] });
  assert.ok((await q(`SELECT 1 FROM game_events WHERE event_type='npc.crime'`)).length >= 1);
  assert.equal((await q(`SELECT status FROM characters WHERE id=$1`, [await idOf('Alice')]))[0].status, 'active');
});

test('fresh heat is not wiped by a stale decay clock', async () => {
  const id = await idOf('Bob');
  await q(`INSERT INTO wanted_status(character_id, heat_score, last_decay_at) VALUES ($1,0,now()-interval '1 day')
    ON CONFLICT (character_id) DO UPDATE SET heat_score=0, wanted_stars=0, last_decay_at=now()-interval '1 day'`, [id]);
  await rest(); await at('Bob', 'market'); await set('Bob', 'status', 'active');
  await ok('bob', '?steal', /pocketed|Caught/, win);
  await tick(pool, world, { rng: lose });
  assert.ok((await q('SELECT heat_score FROM wanted_status WHERE character_id=$1', [id]))[0].heat_score > 0);
});

test('events reach the right audience once', async () => {
  const sent: Delivery[] = [];
  while (await deliverEvents(pool, world, 'test', (d) => { sent.push(d); }));
  assert.ok(sent.some((d) => d.room && /rolled into town/.test(d.text)));
  assert.ok(sent.filter((d) => d.type === 'crime.mugged').every((d) => !d.room && d.to.join() === 'bob'));
  assert.equal(await deliverEvents(pool, world, 'test', () => { throw new Error('should be empty'); }), 0);
});

test('rate limit, audit trail and balanced ledger', async () => {
  await q(`UPDATE worlds SET config='{"rateLimitMax":3}' WHERE id=$1`, [world]);
  await q('DELETE FROM rate_limits');
  const replies: string[] = [];
  for (let i = 0; i < 5; i++) replies.push(await say('bob', '?me'));
  assert.match(replies[4], /Slow down/);
  const actions = (await q('SELECT DISTINCT action FROM audit_logs')).map((r) => r.action);
  for (const a of ['character.created', 'police.arrest', 'organization.joined']) assert.ok(actions.includes(a), a);
  assert.equal((await q('SELECT sum(amount_minor)::int AS n FROM transaction_entries'))[0].n, 0);
});

const reset = async () => {
  await q(`UPDATE worlds SET config='{"rateLimitMax":100000}' WHERE id=$1`, [world]);
  await q('DELETE FROM rate_limits'); await rest();
  await q(`UPDATE police_cases SET status='closed'`); await q('DELETE FROM wanted_status');
  await q(`UPDATE characters SET status='active', health=100 WHERE world_id=$1`, [world]);
  await q(`UPDATE jail_records SET status='released'`);
  await q(`UPDATE hospital_stays SET discharged_at=now() WHERE discharged_at IS NULL`);
};
const held = async (n: string, key: string) => (await q(`SELECT COALESCE(SUM(s.quantity),0)::int AS n FROM inventory_stacks s
  JOIN items i ON i.id=s.item_id WHERE s.character_id=$1 AND i.item_key=$2`, [await idOf(n), key]))[0].n;

test('weapons and armour: buy, equip, upgrade, fight, wear, repair', async () => {
  await reset();
  await ok('dan', '?join Dan', /Welcome/); await fund('Dan', 5000); await set('Dan', 'level', 7);
  await at('Dan', 'docks');
  await ok('dan', '?buy switchblade', /Bought/);
  await ok('dan', '?buy knife', /already own/);
  await ok('dan', '?equip switchblade', /Equipped/);
  await ok('dan', '?upgrade grip switchblade', /got grip/);
  await ok('dan', '?fight slick eddie', /You beat/, win);
  await ok('dan', '?weapons', /Switchblade · 95% · grip/);
  await ok('dan', '?repair knife', /Repaired 🔪 Switchblade for 2/);
  await at('Dan', 'industrial');await ok('dan','?buy shiftline-bag',/Bought/);await ok('dan','?equip shiftline-bag',/Equipped/);
  await at('Dan', 'docks');await ok('dan', '?buy shotgun', /Bought/);
  await ok('dan', '?pawn shotgun', /will not buy/);
  await at('Dan', 'downtown');
  await ok('dan', '?licence', /Not while you are wanted|Licence issued/);
});

test('armed heist has better odds', async () => {
  const chance = async () => (await q(`SELECT (metadata->>'chance')::float AS c FROM bank_robberies WHERE metadata ? 'chance' ORDER BY completed_at DESC LIMIT 1`))[0].c;
  const run = async () => { await reset(); await at('Dan', 'downtown'); await ok('dan', '?heist plan', /planned/); await ok('dan', '?heist go', /take/, win); return chance(); };
  await reset(); await ok('dan', '?unequip weapon', /Cleared/);
  const bare = await run();
  await reset(); await ok('dan', '?equip shotgun', /Equipped/);
  assert.ok((await run()) > bare + 0.05);
});

test('dealer: buy, stash, deal within demand, search and arrest', async () => {
  await reset(); await tick(pool, world, { rng: lose });
  await ok('eve', '?join Eve', /Welcome/); await fund('Eve', 3000); await set('Eve', 'level', 3);
  await at('Eve', 'industrial');
  await ok('eve', '?deal neon', /not have enough items/);
  await ok('eve', '?apply dealer', /Street Plug/);
  await ok('eve', '?work', /\?deal/);
  await ok('eve', '?buy neon 11', /cannot carry/);
  await ok('eve', '?buy neon 8', /Bought 8/);
  await ok('eve', '?stash put neon 5', /Stashed 5/);
  await at('Eve', 'docks');
  const before = await money('Eve'), message = uuid();
  await say('eve', '?deal neon 2', lose, message); await say('eve', '?deal neon 2', lose, message);
  assert.equal(await held('Eve', 'neon'), 1);
  assert.ok((await money('Eve')) > before);
  await q('UPDATE market_prices SET demand_left=0');
  await ok('eve', '?deal neon', /Not enough buyers/);

  await set('Bob', 'level', 3); await at('Bob', 'docks');
  await ok('bob', '?apply police', /Cop/);
  await ok('bob', '?weapons', /Tactical Baton/);
  await ok('bob', '?search Eve', /No grounds/);
  await q(`INSERT INTO wanted_status(character_id, heat_score, wanted_stars) VALUES ($1,30,2)
    ON CONFLICT (character_id) DO UPDATE SET heat_score=30, wanted_stars=2`, [await idOf('Eve')]);
  await ok('bob', '?search Eve', /Seized from Eve: 1× Molly/);
  assert.equal(await held('Eve', 'neon'), 0);
  assert.equal((await q('SELECT sum(quantity)::int AS n FROM stashes'))[0].n, 5);
  await ok('bob', '?quit', /quit/);
  assert.equal(await held('Bob', 'baton'), 0);
});

test('dealer grow plots: buy seeds, capacity, ownership, readiness, one-time harvest and skills',async()=>{
  await reset();
  await ok('grower','?join Grower',/Welcome/);await fund('Grower',1000);await set('Grower','level',2);
  await at('Grower','industrial');
  await ok('grower','?buy seeds 3',/Bought 3/);
  await ok('grower','?apply dealer',/Street Plug/);
  await ok('grower','?skills',/Growing Lv 1/);
  await ok('grower','?plant 2',/No free grow slots/);
  assert.equal(await held('Grower','seeds'),3);
  await ok('grower','?plant 1',/Started 1 plot/);
  const owner=await idOf('Grower');
  const plot=async()=>(await q('SELECT code FROM grow_plots WHERE character_id=$1 ORDER BY code',[owner]))[0].code;
  const ready=async()=>q(`UPDATE grow_plots SET planted_at=now()-interval '15 min',ready_at=now()-interval '1 min' WHERE character_id=$1`,[owner]);
  let id=await plot();
  await ok('grower','?plant 1',/No free grow slots/);
  await ok('grower',`?harvest ${id}`,/not ready/);
  await at('Eve','industrial');
  await ok('eve',`?harvest ${id}`,/not found/);
  await ready();await at('Grower','market');
  await ok('grower',`?harvest ${id}`,/Return to the plot/);
  await at('Grower','industrial');
  // Full bag must not consume the plot or award XP.
  await ok('grower','?buy greenleaf 10',/Bought 10/);
  await ok('grower',`?harvest ${id}`,/cannot carry/);
  await ok('grower','?stash put greenleaf 10',/Stashed 10/);
  const messageId=uuid();const [first,replay]=await Promise.all([say('grower',`?harvest ${id}`,lose,messageId),say('grower',`?harvest ${id}`,lose,messageId)]);
  assert.equal(first,replay);assert.match(first,/Harvested 2/);assert.equal(await held('Grower','greenleaf'),2);
  await ok('grower',`?harvest ${id}`,/not found/);
  await ok('grower','?plant 1',/Started/);id=await plot();await ready();
  await ok('grower',`?harvest ${id}`,/Growing Lv 2/);
  assert.equal(await held('Grower','greenleaf'),4);
  await q("UPDATE market_prices SET demand_left=10 WHERE item_id IN (SELECT id FROM items WHERE item_key='greenleaf')");
  const before=await money('Grower');
  await ok('grower','?deal weed 4',/Sold 4/ ,lose);assert.ok(await money('Grower')>before);
  await ok('grower','?skills',/Street Trade Lv 1 · 20 XP/);
  await ok('grower','?plant 1',/Started/);id=await plot();
  await q(`UPDATE worlds SET config=config||'{"substancesEnabled":false}' WHERE id=$1`,[world]);
  await ok('grower','?plant 1',/are off/);
  await ok('grower',`?harvest ${id}`,/are off/);
  await ok('grower',`?grow abandon ${id}`,/Discarded/);
  await q(`UPDATE worlds SET config=config||'{"substancesEnabled":true}' WHERE id=$1`,[world]);
  assert.equal((await q('SELECT count(*)::int AS n FROM grow_plots WHERE character_id=$1',[owner]))[0].n,0);
});

test('arrest takes firearms and revokes the licence', async () => {
  await reset(); await at('Dan', 'downtown'); await at('Bob', 'downtown');
  await ok('dan', '?licence', /Licence issued|Already/);
  await q(`UPDATE characters SET level=3 WHERE id=$1`, [await idOf('Bob')]);
  await ok('bob', '?apply police', /Cop/);
  await q(`INSERT INTO wanted_status(character_id, heat_score, wanted_stars) VALUES ($1,30,2)`, [await idOf('Dan')]);
  await ok('dan', '?steal', /./, lose);
  await at('Dan', 'downtown');
  await q(`UPDATE police_case_suspects SET suspicion_score=90 WHERE character_id=$1`, [await idOf('Dan')]);
  await q(`UPDATE police_cases SET status='open' WHERE id IN (SELECT case_id FROM police_case_suspects WHERE character_id=$1)`, [await idOf('Dan')]);
  await ok('bob', '?arrest Dan', /Arrested/);
  assert.equal(await held('Dan', 'shotgun'), 0);
  assert.equal(await held('Dan', 'knife'), 1);
  assert.equal((await q(`SELECT status FROM licences WHERE character_id=$1`, [await idOf('Dan')]))[0].status, 'revoked');
  await ok('bob', '?quit', /quit/);
});

test('substance effects start once and crash once', async () => {
  await reset(); await at('Eve', 'industrial');
  await ok('eve', '?stash take neon 2', /Took 2/);
  await ok('eve', '?use neon', /Used 🪩 Molly/);
  await ok('eve', '?use neon', /wear off/);
  await q('UPDATE active_effects SET ends_at=now(), blocked_until=now()');
  await q(`UPDATE characters SET health=50 WHERE id=$1`, [await idOf('Eve')]);
  await tick(pool, world, { rng: lose }); await tick(pool, world, { rng: lose });
  assert.equal((await q('SELECT health FROM characters WHERE id=$1', [await idOf('Eve')]))[0].health, 45); // -15 once, +5 twice
  await q(`UPDATE worlds SET config=config||'{"substancesEnabled":false}' WHERE id=$1`, [world]);
  await ok('eve', '?use neon', /are off/);
  assert.equal((await q('SELECT sum(amount_minor)::int AS n FROM transaction_entries'))[0].n, 0);
});


test('living city migration is idempotent and backfills old worlds',async()=>{
  await q("DELETE FROM job_definitions WHERE job_key='designer'");
  await q("DELETE FROM hustle_missions WHERE template_id IN (SELECT id FROM hustle_templates WHERE template_key='poster')");
  await q("DELETE FROM hustle_templates WHERE template_key='poster'");
  const migration=readFileSync(new URL('../db/007_living_city.sql',import.meta.url),'utf8');
  await pool.query(migration);await pool.query(migration);
  await pool.query(readFileSync(new URL('../db/014_database_catalog.sql',import.meta.url),'utf8'));await seed(pool);
  assert.equal((await q("SELECT id FROM job_definitions WHERE job_key='designer'"))[0].id,stableId(world,'job','designer'));
  assert.equal((await q("SELECT count(*) AS n FROM hustle_templates WHERE template_key='poster'"))[0].n,1);
  await tick(pool,world,{rng:lose,simulateNpc:false});
});

test('quick gigs use real supplies, award once and never teleport; creative skill persists between jobs',async()=>{
  await reset();
  await ok('creative','?join Creative',/Welcome/);
  await ok('creative','?apply dj',/DJ/);
  for(let i=0;i<3;i++){await rest();await ok('creative','?work',/Creative Arts/,win);}
  await ok('creative','?apply designer',/Designer/);
  await ok('creative','?skills',/Creative Arts Lv 2/);
  await rest();
  const task=await code('Block Party Poster'), before=await money('Creative'), message=uuid();
  await ok('creative','?gig '+task,/go docks/);
  await ok('creative','?accept '+task,/go docks/);
  assert.equal(await money('Creative'),before);
  assert.equal((await q('SELECT status FROM hustle_missions WHERE code=$1',[task]))[0].status,'available');
  await ok('creative','?go docks',/Docks/);
  const results=await Promise.all([say('creative','?gig '+task,win,message),say('creative','?gig '+task,win,message)]);
  assert.equal(results[0],results[1]);assert.match(results[0],/complete/);
  assert.equal(await money('Creative')-before,65);
  await rest();await ok('creative','?go market',/Little Italy/);
  const char=await idOf('Creative'), location=(await q('SELECT district_id FROM characters WHERE id=$1',[char]))[0].district_id;
  const supply=await code('Morning Sit-Down');await rest();
  const cash=await money('Creative');await ok('creative','?gig '+supply,/60 net/,win);
  assert.equal(await money('Creative')-cash,60);
  assert.equal((await q('SELECT district_id FROM characters WHERE id=$1',[char]))[0].district_id,location);
  await rest();await set('Creative','level',3);const costly=await code('White Christmas');
  await ok('creative','?go industrial',/Foundry/);
  const wallet=await money('Creative');await ok('creative','?deposit '+wallet,/Deposited/);
  await ok('creative','?gig '+costly,/Not enough money/);
  assert.equal((await q('SELECT status FROM hustle_missions WHERE code=$1',[costly]))[0].status,'available');
});

test('NPC robberies target only active players, respect wallet cap and victim cooldown, and police arrest NPCs',async()=>{
  await reset();
  await ok('victim','?join Victim',/Welcome/);
  const victim=await idOf('Victim'), account=(await q('SELECT account_id FROM characters WHERE id=$1',[victim]))[0].account_id;
  await q("UPDATE characters SET created_at=now()-interval '10 minutes',last_played_at=now() WHERE id=$1",[victim]);
  await ok('victim','?deposit 50',/Deposited/);
  await q(`UPDATE worlds SET config='{"rateLimitMax":100000,"npcCrimeChance":1,"npcPlayerTargetChance":1,"npcArrestChance":0}' WHERE id=$1`,[world]);
  await q('UPDATE cities SET npc_next_at=NULL');
  const before=await money('Victim');
  await tick(pool,world,{rng:win,activeAccountIds:[account]});
  assert.equal(before-await money('Victim'),15);
  assert.match(await say('victim','?bank'),/Bank 50/);
  const caseRow=(await q(`SELECT k.id,s.character_id FROM police_cases k JOIN police_case_suspects s ON s.case_id=k.id
    JOIN crime_records r ON r.id=k.crime_record_id WHERE r.metadata->>'victimCharacterId'=$1 ORDER BY k.opened_at DESC LIMIT 1`,[victim]))[0];
  assert.ok(caseRow);
  const after=await money('Victim');
  assert.ok((await q(`SELECT 1 FROM game_events WHERE actor_character_id=$1 AND event_type='crime.mugged' AND visibility='character_private'`,[victim])).length);
  await q('UPDATE cities SET npc_next_at=NULL');await tick(pool,world,{rng:win,activeAccountIds:[account]});
  assert.equal(await money('Victim'),after);
  await q("DELETE FROM cooldowns WHERE character_id=$1 AND action_key='npc.victim'",[victim]);
  await q('UPDATE cities SET npc_next_at=NULL');await tick(pool,world,{rng:win,activeAccountIds:[]});
  assert.equal(await money('Victim'),after);
  // Force the player-target roll after the respite. Every potential attacker is now a friend.
  await q(`INSERT INTO npc_relationships(npc_character_id,other_character_id,affinity,last_interaction)
    SELECT id,$1,25,'talk' FROM characters WHERE npc_role='criminal'
    ON CONFLICT(npc_character_id,other_character_id) DO UPDATE SET affinity=25`,[victim]);
  await q('UPDATE cities SET npc_next_at=NULL');
  await tick(pool,world,{rng:win,activeAccountIds:[account]});
  assert.equal(await money('Victim'),after);
  assert.equal((await q("SELECT 1 FROM cooldowns WHERE character_id=$1 AND action_key='npc.victim'",[victim])).length,0);
  await q("UPDATE police_cases SET status='closed' WHERE id<>$1",[caseRow.id]);
  await q("UPDATE police_cases SET opened_at=now()-interval '2 minutes' WHERE id=$1",[caseRow.id]);
  await q('UPDATE police_case_suspects SET suspicion_score=10 WHERE case_id=$1',[caseRow.id]);
  await q('DELETE FROM wanted_status WHERE character_id=$1',[caseRow.character_id]);
  await q("UPDATE characters SET district_id=(SELECT id FROM districts WHERE city_id=characters.city_id AND slug='docks') WHERE id=$1",[caseRow.character_id]);
  await q(`UPDATE worlds SET config='{"rateLimitMax":100000,"npcCrimeChance":0,"npcArrestChance":1}' WHERE id=$1`,[world]);
  await q('UPDATE cities SET npc_next_at=NULL');
  await tick(pool,world,{rng:win,activeAccountIds:[]});
  assert.equal((await q('SELECT suspicion_score FROM police_case_suspects WHERE case_id=$1',[caseRow.id]))[0].suspicion_score,35);
  await q('UPDATE cities SET npc_next_at=NULL');
  await tick(pool,world,{rng:win,activeAccountIds:[]});
  assert.equal((await q('SELECT status FROM characters WHERE id=$1',[caseRow.character_id]))[0].status,'jailed');
  assert.ok((await q("SELECT 1 FROM arrests WHERE character_id=$1 AND officer_id IS NOT NULL AND reason_code='npc_patrol'",[caseRow.character_id])).length);
});

test('city power: migration, XP standings, one event claim and secret weekly ballot',async()=>{
  await pool.query(readFileSync(new URL('../db/008_city_power.sql',import.meta.url),'utf8'));
  await ok('power-candidate','?join Councillor Ava',/Welcome/);
  await ok('power-voter','?join Voter Ben',/Welcome/);
  await set('Councillor Ava','experience',110);await set('Councillor Ava','level',2);
  await set('Voter Ben','experience',110);await set('Voter Ben','level',2);
  await ok('power-candidate','?apply politician',/City Councillor/);
  await ok('power-candidate','?work',/Civic Leadership/);
  await ok('power-candidate','?campaign',/ballot/);
  await ok('power-candidate','?campaign',/already/);
  await ok('power-voter','?election',/Councillor Ava/);
  await ok('power-candidate','?vote Councillor Ava',/another candidate/);
  await ok('power-voter','?vote Councillor Ava',/private ballot/);
  await ok('power-voter','?vote Councillor Ava',/already voted/);
  const candidate=await idOf('Councillor Ava');
  const before=(await q('SELECT experience FROM characters WHERE id=$1',[candidate]))[0].experience;
  await tick(pool,world,{rng:win,simulateNpc:false});
  await ok('power-candidate','?event',/challenge/);
  const [a,b]=await Promise.all([say('power-candidate','?challenge'),say('power-candidate','?challenge')]);
  assert.equal([a,b].filter(s=>s.includes('+45 XP')).length,1);
  assert.equal([a,b].filter(s=>s.includes('already completed')).length,1);
  assert.equal((await q('SELECT experience FROM characters WHERE id=$1',[candidate]))[0].experience-before,45);
  await ok('power-candidate','?career',/City rank #/);
  const board=await say('power-candidate','?ranks');
  assert.match(board,/City power rankings/);
  assert.doesNotMatch(board,/Wallet|Bank|Voter Ben.*voted/);
  assert.match(await say('power-candidate','?election'),/Mayor: Vacant/);
});

test('real jail history escalates, expires, preserves bail price, releases once, and ignores old convictions',async()=>{
  const {jail}=await import('../src/handlers/crime.ts');
  const {transaction}=await import('../src/db.ts');
  const {lockWorld}=await import('../src/engine.ts');
  const {DEFAULTS}=await import('../src/config.ts');
  await ok('recidivist','?join Recidivist',/Welcome/);
  const id=await idOf('Recidivist');
  await fund('Recidivist',2000);
  await q(`UPDATE worlds SET config='{"rateLimitMax":100000,"npcCrimeChance":0,"npcArrestChance":0}' WHERE id=$1`,[world]);
  const arrest=()=>transaction(pool,async db=>{
    await lockWorld(db,world);
    const c=(await db.query('SELECT * FROM characters WHERE id=$1',[id])).rows[0];
    return jail({db,config:DEFAULTS,rng:win,requestId:uuid()},c,null,null,'caught_in_act');
  });
  const expire=()=>q(`UPDATE jail_records SET started_at=now()-interval '1 hour',release_at=now()-interval '1 second' WHERE character_id=$1 AND status='incarcerated'`,[id]);
  const first=await arrest();assert.equal(first.seconds,90);
  await assert.rejects(arrest(),{code:'IN_JAIL'});
  await ok('recidivist','?me',/Jail: \d+s left · Bail 150/);
  await ok('recidivist','?go downtown',/in jail.*Bail 150/);
  // A bail payment counts as a prior offence; duplicate request cannot pay twice.
  const b=uuid();const cash=await money('Recidivist');
  assert.equal(await say('recidivist','?bail',win,b),await say('recidivist','?bail',win,b));
  assert.equal(cash-await money('Recidivist'),150);
  const second=await arrest();assert.equal(second.seconds,135);assert.equal(second.bailCost,300);
  // The new stored price does not change with subsequent config edits.
  await q(`UPDATE worlds SET config='{"rateLimitMax":100000,"bailPerStar":999,"npcCrimeChance":0,"npcArrestChance":0}' WHERE id=$1`,[world]);
  await ok('recidivist','?me',/Bail 300/);
  await expire();const before=await money('Recidivist');
  await ok('recidivist','?bail',/No bail charged/);assert.equal(await money('Recidivist'),before);
  const third=await arrest();assert.equal(third.seconds,180);
  await expire();await ok('recidivist','?me',/Level 1/);
  assert.equal((await q('SELECT status FROM characters WHERE id=$1',[id]))[0].status,'active');
  // Both historic arrests and jail records were updated; no duplicate release event.
  assert.equal((await q(`SELECT count(*)::int n FROM arrests WHERE character_id=$1 AND status='released'`,[id]))[0].n,3);
  await q(`UPDATE jail_records SET started_at=now()-interval '8 days' WHERE character_id=$1`,[id]);
  assert.equal((await arrest()).seconds,90);
  await expire();await tick(pool,world,{rng:lose,simulateNpc:false});
  assert.equal((await q('SELECT status FROM characters WHERE id=$1',[id]))[0].status,'active');
  await pool.query(readFileSync(new URL('../db/010_repeat_sentences.sql',import.meta.url),'utf8'));
  assert.equal((await q(`SELECT count(*)::int n FROM jail_records WHERE character_id=$1 AND bail_minor IS NULL`,[id]))[0].n,0);
});

test('academy and property portfolio use existing XP and transactional bank ledger',async()=>{
  await reset();
  await ok('student','?join Student',/Welcome/);
  await q("UPDATE worlds SET config=config||'{\"propertyMarketSwingPercent\":0}'::jsonb WHERE id=$1",[world]);
  await fund('Student',2000);await set('Student','level',3);
  await ok('student','?train creative',/downtown/i);
  await ok('student','?go 1',/Downtown/);
  const before=await money('Student');
  await ok('student','?train creative',/\+15 skill XP/);
  assert.equal(await money('Student'),before-25);
  await ok('student','?train creative',/wait/i);
  const id=await idOf('Student');
  assert.equal((await q("SELECT xp FROM character_skills WHERE character_id=$1 AND skill_key='creative'",[id]))[0].xp,15);
  await ok('student','?deposit 1000',/1000/);
  await ok('student','?property buy 1',/Purchased Market Loft/);
  await ok('student','?property buy 1',/already own/i);
  await q("UPDATE property_deeds SET rent_cursor=now()-interval '8 hours 30 minutes' WHERE character_id=$1",[id]);
  const request=uuid();
  const collected=await say('student','?property collect',win,request);
  assert.match(collected,/\+144 to bank/);
  assert.equal(await say('student','?property collect',win,request),collected);
  await ok('student','?property collect',/No rent ready/);
  await ok('student','?property sell 1',/Sold Market Loft · \+487/);
  assert.equal((await q('SELECT count(*)::int n FROM property_deeds WHERE character_id=$1',[id]))[0].n,0);
});

test('hospital treatment is single-use, prevents movement and restores health at discharge',async()=>{
  await reset();await ok('patient','?join Patient',/Welcome/);
  await ok('patient','?buy 21',/Bought/);await ok('patient','?buy 21',/Bought/);
  const id=await idOf('Patient');
  const {admit}=await import('../src/hospital.ts');
  const {transaction}=await import('../src/db.ts');
  const {lockWorld}=await import('../src/engine.ts');
  const {DEFAULTS}=await import('../src/config.ts');
  await set('Patient','health',12);
  await transaction(pool,async db=>{
    await lockWorld(db,world);const c=(await db.query('SELECT * FROM characters WHERE id=$1',[id])).rows[0];
    await admit({db,config:DEFAULTS,rng:win,requestId:uuid()},c,'knockout');
  });
  await ok('patient','?go 1',/Recovering in hospital/);
  await ok('patient','?treat 21',/recovery left/);
  await ok('patient','?treat 21',/already used/);
  assert.equal(await held('Patient','clinic-wrap'),1);
  await q("UPDATE hospital_stays SET admitted_at=now()-interval '2 minutes',release_at=now()-interval '1 second' WHERE character_id=$1 AND discharged_at IS NULL",[id]);
  await ok('patient','?me',/❤️ 100/);
  assert.equal((await q('SELECT status FROM characters WHERE id=$1',[id]))[0].status,'active');
});

test('serious cases defer fine and bail to hearing, weak evidence dismisses without fine',async()=>{
  await reset();await ok('defendant','?join Defendant',/Welcome/);await fund('Defendant',3000);
  const id=await idOf('Defendant');
  const {jail,recordCrime}=await import('../src/handlers/crime.ts');
  const {transaction}=await import('../src/db.ts');
  const {lockWorld}=await import('../src/engine.ts');
  const {DEFAULTS}=await import('../src/config.ts');
  const book=async(score:number)=>transaction(pool,async db=>{
    await lockWorld(db,world);
    const c=(await db.query('SELECT * FROM characters WHERE id=$1',[id])).rows[0],w={db,config:DEFAULTS,rng:win,requestId:uuid()};
    const crime=await recordCrime(w,c,'fight','success',8,true);
    const k=(await db.query('SELECT id FROM police_cases WHERE crime_record_id=$1',[crime])).rows[0];
    await db.query('UPDATE police_case_suspects SET suspicion_score=$2 WHERE case_id=$1',[k.id,score]);
    return jail(w,c,k.id,null,'npc_patrol');
  });
  const hearing=()=>q("UPDATE jail_records SET hearing_at=now()-interval '1 second' WHERE character_id=$1 AND status='incarcerated'",[id]);
  const before=await money('Defendant');
  assert.equal((await book(50)).hearing,true);
  await ok('defendant','?bail',/Awaiting court/);
  assert.equal(await money('Defendant'),before);
  await hearing();await ok('defendant','?court',/No active jail/);
  assert.equal(await money('Defendant'),before);
  assert.equal((await q("SELECT count(*)::int n FROM arrests WHERE character_id=$1 AND status='dismissed'",[id]))[0].n,1);
  assert.equal((await book(90)).priorOffences,0);
  await hearing();await ok('defendant','?court',/Bail 150/);
  assert.equal(await money('Defendant'),before-50);
  await ok('defendant','?bail',/bail/i);
  assert.equal(await money('Defendant'),before-200);
});

test('live catalogue updates commands and preserves edits on reseed',async()=>{
  await reset();
  await ok('catalog_test','?join CatalogTest',/Welcome/);
  await q("UPDATE districts SET shortcut=99,name='New Downtown' WHERE world_id=$1 AND slug='downtown'",[world]);
  await q("UPDATE items SET shortcut=98,name='New Espresso' WHERE world_id=$1 AND item_key='coffee'",[world]);
  await q("UPDATE property_definitions SET price_minor=777 WHERE world_id=$1 AND property_key='market-loft'",[world]);
  await q("UPDATE job_definitions SET base_pay_minor=88 WHERE world_id=$1 AND job_key='dj'",[world]);
  await q("UPDATE skill_definitions SET academy_enabled=false WHERE world_id=$1 AND skill_key='creative'",[world]);
  await q("UPDATE characters SET name='Mama R.' WHERE world_id=$1 AND name='Mama Rosalia'",[world]);
  await seed(pool);
  await ok('catalog_test','?map',/#99 · \?go 99/);
  await ok('catalog_test','?shop',/New Espresso.*#98/);
  await ok('catalog_test','?buy 98',/Bought 1×.*New Espresso/);
  const quote=await q("SELECT price_minor FROM property_definitions WHERE world_id=$1 AND shortcut=1",[world]);
  assert.equal(Number(quote[0].price_minor),777);
  await ok('catalog_test','?properties',/Market Loft .*?\d+ bank/);
  await ok('catalog_test','?jobs',/88/);
  await ok('catalog_test','?talk Mama R.',/Mama R\./);
  await ok('catalog_test','?go 99',/New Downtown/);
  await ok('catalog_test','?train creative',/Unknown workshop/);
  const {loadCatalog}=await import('../src/catalog.ts');
  const city=(await q("SELECT city_id FROM characters WHERE id=$1",[await idOf('CatalogTest')]))[0].city_id;
  const live=await loadCatalog(pool,world,city);
  assert.equal(live.ITEMS.find(i=>i.key==='coffee').shortcut,98);
  assert.equal(live.JOBS.find(i=>i.key==='dj').pay,88);
  assert.ok(live.MISSIONS.some(m=>m.boss==='Mama R.'));
  assert.equal(live.PROPERTIES.find(p=>p.key==='market-loft').price,777);
});

test('NPC memory persists across failed mugging, replay, talking and renames',async()=>{
  await ok('rapport','?join Rapport',/Welcome/);
  const player=await idOf('Rapport');
  const npc=(await q(`SELECT c.id,c.name,c.district_id FROM characters c JOIN player_accounts a ON a.id=c.account_id
    WHERE c.world_id=$1 AND a.is_npc AND c.status='active' AND c.health>=20 ORDER BY c.name LIMIT 1`,[world]))[0];
  assert.ok(npc);
  await set('Rapport','district_id',npc.district_id);
  const safeName=npc.name.replaceAll('"','');
  const request=uuid();
  await ok('rapport','?mug '+safeName,/got away/,lose);
  const memory=async()=>(await q('SELECT affinity,encounters,hostile_encounters FROM npc_relationships WHERE npc_character_id=$1 AND other_character_id=$2',[npc.id,player]))[0];
  assert.deepEqual(await memory(),{affinity:-25,encounters:1,hostile_encounters:1});
  const text='?talk '+safeName;
  const first=await say('rapport',text,win,request);assert.match(first,/remember what you did/);
  assert.equal(await say('rapport',text,win,request),first);
  await say('rapport',text,win);
  assert.deepEqual(await memory(),{affinity:-22,encounters:2,hostile_encounters:1});
  await q('UPDATE characters SET name=$2 WHERE id=$1',[player,'Rapport Renamed']);
  assert.deepEqual(await memory(),{affinity:-22,encounters:2,hostile_encounters:1});
  await q("UPDATE npc_relationships SET last_talk_at=now()-interval '6 minutes' WHERE npc_character_id=$1 AND other_character_id=$2",[npc.id,player]);
  await ok('rapport',text,/wary/);
  assert.equal((await memory()).affinity,-19);
});

test('home security, vault, mortgage and offline raid share real ledger and court state',async()=>{
  await reset();
  await q("UPDATE worlds SET config=config||'{\"propertyMarketSwingPercent\":0}'::jsonb WHERE id=$1",[world]);
  await q("UPDATE property_definitions SET price_minor=650 WHERE world_id=$1 AND property_key='market-loft'",[world]);
  await ok('landlord','?join LandLord',/Welcome/);await ok('intruder','?join Intruder',/Welcome/);
  await fund('LandLord',4000);await set('LandLord','level',3);await set('Intruder','level',3);
  await ok('landlord','?deposit 3000',/3000/);
  await ok('landlord','?property buy 1',/Market Loft/);
  await ok('landlord','?property mortgage 3',/Mortgage approved/);
  const owner=await idOf('LandLord'),attacker=await idOf('Intruder');
  const deed=async(key='market-loft')=>(await q('SELECT * FROM property_deeds WHERE character_id=$1 AND property_key=$2',[owner,key]))[0];
  const ledger=async(code:string)=>(await q(`SELECT COALESCE(SUM(e.amount_minor),0)::int AS n FROM ledger_accounts a
    JOIN transaction_entries e ON e.ledger_account_id=a.id WHERE a.world_id=$1 AND a.account_code=$2`,[world,code]))[0].n;
  assert.equal((await deed()).is_home,true);
  assert.equal((await deed('downtown-suite')).mortgage_minor,1232);
  await ok('landlord','?home 3',/Civic Office Suite/);assert.equal((await deed('downtown-suite')).is_home,true);
  await ok('landlord','?home 1',/Market Loft/);
  await at('LandLord','market');await at('Intruder','market');
  await ok('landlord','?vault deposit 200',/Balance 200/);
  const safe='vault:'+ (await deed()).id;
  let bank=await ledger('bank:'+owner);
  await ok('landlord','?home alarm',/Alarm installed/);assert.equal(await ledger('bank:'+owner),bank-120);
  await ok('landlord','?home alarm',/already installed/);
  await ok('landlord','?home police',/Police detail hired/);
  await ok('landlord','?home police',/already active/);assert.equal(await ledger('bank:'+owner),bank-220);
  assert.equal((await deed()).alarm_installed,true);assert.equal((await deed('downtown-suite')).alarm_installed,false);
  // Patrol expires by timestamp, with no background charge.
  await q("UPDATE property_deeds SET patrol_until=now()-interval '1 second' WHERE id=$1",[(await deed()).id]);
  await ok('landlord','?home security',/Police: Off/);
  assert.equal(await ledger('bank:'+owner),bank-220);
  bank=await ledger('bank:'+owner);
  const raid=async(rng:()=>number)=>(await handleMessage(pool,world,{provider:'test',userId:'intruder',messageId:uuid(),text:'?heist landlord'},{rng,onlineAccounts:[]}))!;
  const won=await raid(win);assert.equal(won.ok,true);assert.match(won.text,/SUCCESS/);
  assert.equal(await ledger(safe),160);assert.equal(await ledger('bank:'+owner),bank);
  const first=(await q('SELECT * FROM home_incidents WHERE owner_id=$1 ORDER BY occurred_at DESC LIMIT 1',[owner]))[0];
  assert.equal(first.sleeping,true);assert.equal(first.alarm,true);assert.equal(first.lost_minor,40);
  assert.equal((await raid(win)).ok,false);
  await q("DELETE FROM cooldowns WHERE character_id IN ($1,$2)",[owner,attacker]);
  await q('UPDATE property_deeds SET raid_ready_at=NULL WHERE id=$1',[(await deed()).id]);
  await ok('landlord','?home police',/Police detail hired/);
  const caught=await raid(()=>.65);assert.match(caught.text,/ARRESTED/);
  const record=(await q(`SELECT j.court_phase,j.sentence_seconds,k.case_type FROM jail_records j JOIN arrests a ON a.id=j.arrest_id
    JOIN police_cases k ON k.id=a.case_id WHERE j.character_id=$1 ORDER BY j.started_at DESC LIMIT 1`,[attacker]))[0];
  assert.equal(record.case_type,'aggravated_burglary');assert.equal(record.court_phase,'pending');assert.ok(record.sentence_seconds>=158);
  await q("UPDATE property_deeds SET rent_cursor=now()-interval '2 hours 1 minute' WHERE character_id=$1 AND property_key='downtown-suite'",[owner]);
  await ok('landlord','?property collect',/120 loan repaid/);
  assert.equal((await deed('downtown-suite')).mortgage_minor,1112);
  await ok('landlord','?property sell 1',/Vault returned 160/);
  assert.equal(await ledger(safe),0);assert.equal((await deed('downtown-suite')).is_home,true);
});

test('kingpin expansion migrates an existing city and provisions new cities once',async()=>{
  const before=(await q("SELECT payload FROM game_blueprints WHERE key='default'"))[0].payload;
  const old={...before,ITEMS:before.ITEMS.filter((i:any)=>i.shortcut<26),NPCS:before.NPCS.filter((n:any)=>!['kingpin'].includes(n.role)&&!['celeste-the-ledger','elias-park','captain-vega','rico-lucky'].includes(n.artKey)),MISSIONS:before.MISSIONS.filter((m:any)=>!['crown_audience','rey_accord'].includes(m.key)),BUSINESSES:before.BUSINESSES.map((b:any)=>({...b,sells:b.sells.filter((key:string)=>!['brass-regent','midnight-compact','iron-sentinel','nightwatch-carbine'].includes(key))}))};
  await q("UPDATE game_blueprints SET payload=$1 WHERE key='default'",[old]);
  const w=await seed(pool,'legacy-expansion-test');
  assert.equal((await q("SELECT count(*)::int AS n FROM characters WHERE world_id=$1 AND npc_role='kingpin'",[w]))[0].n,0);
  const migration=readFileSync(new URL('../db/017_kingpins_and_arsenal.sql',import.meta.url),'utf8');
  await pool.query(migration);
  const check=async()=> (await q(`SELECT c.name,c.level,o.name AS crew FROM characters c
    JOIN organizations o ON o.founder_character_id=c.id JOIN organization_members m ON m.organization_id=o.id AND m.character_id=c.id
    WHERE c.world_id=$1 AND c.npc_role='kingpin' ORDER BY c.name`,[w]));
  const bosses=await check();assert.equal(bosses.length,2);assert.ok(bosses.every(b=>b.level>=20));
  assert.equal((await q("SELECT count(*)::int AS n FROM items WHERE world_id=$1 AND shortcut BETWEEN 26 AND 29",[w]))[0].n,4);
  await pool.query(migration);assert.deepEqual(await check(),bosses);
  await seed(pool,'legacy-expansion-test','second-city','Second City');assert.equal((await check()).length,4);
});

test('personal incident dashboard persists actual private victim events, including without a property',async()=>{
  await ok('alertattacker','?join AlertAttacker',/Welcome/);
  await ok('alertvictim','?join AlertVictim',/Welcome/);
  await at('AlertAttacker','market');await at('AlertVictim','market');
  await rest();await ok('alertattacker','?mug AlertVictim',/You got/,win);
  await rest();await ok('alertattacker','?fight AlertVictim',/You beat|won/,win);
  const id=await idOf('AlertVictim'),other=await idOf('AlertAttacker');
  const city=(await q('SELECT city_id FROM characters WHERE id=$1',[id]))[0].city_id;
  // Includes a misleading public event addressed to another person and an
  // already-delivered private event. Only the actual victim sees their history.
  await q(`INSERT INTO game_events(world_id,city_id,actor_character_id,event_type,visibility,payload)
    VALUES($1,$2,$3,'crime.mugged','public','{"text":"public decoy"}')`,[world,city,other]);
  await q("UPDATE game_events SET delivered_at=now() WHERE actor_character_id=$1",[id]);
  const {panelState}=await import('../src/panel-state.ts');
  const victim=await panelState(pool,world,city,'test','alertvictim');
  const attacker=await panelState(pool,world,city,'test','alertattacker');
  assert.equal(victim.home?.home,null);
  assert.ok(victim.home?.alerts.some((a:any)=>a.type==='crime.mugged'&&a.text.includes('AlertAttacker')));
  assert.ok(victim.home?.alerts.some((a:any)=>a.type==='crime.attacked'));
  assert.ok(!attacker.home?.alerts.some((a:any)=>a.text.includes('public decoy')||a.type==='crime.mugged'&&a.text.includes('AlertAttacker')));
});

test('ambitions drive career transitions, guarded turf and jail recovery',async()=>{
  const {progressCareer,ambition,loseUnguardedTurf,recoveringSql}=await import('../src/ambitions.ts');
  const {DEFAULTS}=await import('../src/config.ts');
  const id=await seed(pool,'ambitions-test');
  const db=await pool.connect();
  try{
    await db.query('BEGIN');
    const w={db,config:DEFAULTS,rng:win,requestId:uuid()};
    const first=async(sql:string,params:unknown[])=>(await db.query(sql,params)).rows[0];
    await db.query("UPDATE worlds SET config=config||'{\"npcFriendWarningChance\":0.72}'::jsonb WHERE id=$1",[id]);
    const migration=readFileSync(new URL('../db/028_resident_goals.sql',import.meta.url),'utf8');
    await db.query(migration.replace('BEGIN;','').replace('COMMIT;',''));
    assert.equal((await first('SELECT config FROM worlds WHERE id=$1',[id])).config.npcFriendWarningChance,.72);
    const elias=await first("SELECT * FROM characters WHERE world_id=$1 AND npc_art_key='elias-park'",[id]);
    assert.equal(ambition(elias),'Enter politics');
    assert.equal(await progressCareer(w,elias),undefined);
    await db.query("UPDATE employment_records SET started_at=now()-interval '11 minutes' WHERE character_id=$1",[elias.id]);
    const promoted=await progressCareer(w,elias);
    assert.equal(promoted.job_key,'politician');
    assert.equal(ambition({...elias,job_key:promoted.job_key}),'Run for mayor');
    assert.equal(await progressCareer(w,elias),undefined);
    const boss=await first("SELECT c.*,o.id AS org FROM characters c JOIN organizations o ON o.founder_character_id=c.id WHERE c.world_id=$1 LIMIT 1",[id]);
    await db.query('INSERT INTO district_territories VALUES($1,$2)',[boss.district_id,boss.org]);
    await db.query("UPDATE characters SET status='jailed' WHERE id=$1",[boss.id]);
    await db.query('UPDATE characters SET district_id=$1 WHERE id=$2',[boss.district_id,elias.id]);
    await db.query("INSERT INTO organization_members(organization_id,character_id,role_id) SELECT $1,$2,id FROM organization_roles WHERE organization_id=$1 AND role_key='member'",[boss.org,elias.id]);
    const held=()=>first('SELECT 1 FROM district_territories WHERE district_id=$1',[boss.district_id]);
    await loseUnguardedTurf(w,boss);
    assert.ok(await held());
    await db.query("UPDATE characters SET status='jailed' WHERE id IN (SELECT character_id FROM organization_members WHERE organization_id=$1)",[boss.org]);
    await loseUnguardedTurf(w,boss);
    assert.equal(await held(),undefined);
    await db.query("INSERT INTO jail_records(character_id,sentence_seconds,release_at,status,released_at) VALUES($1,10,now(),'released',now())",[boss.id]);
    const recovering=async()=> (await first(`SELECT ${recoveringSql} AS flag FROM characters c WHERE id=$1`,[boss.id])).flag;
    assert.equal(await recovering(),true);
    await db.query("UPDATE jail_records SET started_at=now()-interval '8 minutes',release_at=now()-interval '6 minutes',released_at=now()-interval '6 minutes' WHERE character_id=$1",[boss.id]);
    assert.equal(await recovering(),false);
  } finally {await db.query('ROLLBACK');db.release();}
});

test('a trusted local can foil a mugging privately, with normal victim respite',async()=>{
  const id=await seed(pool,'witness-test');
  const command=async(text:string)=>handleMessage(pool,id,{provider:'test',userId:'protected',messageId:uuid(),text},{rng:win});
  await command('?join Protected');
  const [v]=await q("UPDATE characters SET created_at=now()-interval '1 hour',last_played_at=now() WHERE world_id=$1 AND name='Protected' RETURNING *",[id]);
  await q(`UPDATE worlds SET config='{"npcCrimeChance":1,"npcPlayerTargetChance":1,"npcFriendWarningChance":1,"npcArrestChance":0}' WHERE id=$1`,[id]);
  await q(`INSERT INTO npc_relationships(npc_character_id,other_character_id,affinity,last_interaction)
    SELECT id,$1,25,'talk' FROM characters WHERE district_id=$2 AND npc_role='worker'`,[v.id,v.district_id]);
  await tick(pool,id,{rng:win,activeAccountIds:[v.account_id]});
  const [event]=await q("SELECT * FROM game_events WHERE actor_character_id=$1 AND event_type='crime.mugged'",[v.id]);
  assert.equal(event.visibility,'character_private');
  assert.match(event.payload.text,/warned you/);
  assert.ok((await q("SELECT 1 FROM cooldowns WHERE character_id=$1 AND action_key='npc.victim'",[v.id])).length);
});
