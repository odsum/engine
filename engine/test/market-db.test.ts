// PostgreSQL integration: disposable database, never production. Requires CREATEDB.
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {seed} from '../src/seed.ts';
import {handleMessage} from '../src/chat.ts';
import {execute} from '../src/engine.ts';
import {balance as getBalance,bank,wallet} from '../src/core.ts';
import {DEFAULTS} from '../src/config.ts';
const dbName='market_test_'+process.pid;
const admin=new pg.Pool({database:'postgres'});
let pool:pg.Pool,world:string,city:string,downtown:string;
const q=async(sql:string,args:unknown[]=[]) => (await pool.query(sql,args)).rows;
const users:Record<string,{id:string,account:string}>={};
const say=(u:string,text:string,nickname=u)=>handleMessage(pool,world,{provider:'stumblechat',userId:u,nickname,text,messageId:randomUUID()},{cityId:city});
const run=(u:string,input:string,requestId=randomUUID(),rng=()=>0)=>execute(pool,{accountId:users[u].account,worldId:world,input,requestId},{rng});
const ok=async(u:string,input:string)=>{const r=await run(u,input);assert.equal(r.success,true,JSON.stringify(r));return (r as any).data;};
const reject=async(u:string,input:string,code:string)=>{const r=await run(u,input);assert.equal(r.success,false,JSON.stringify(r));assert.equal((r as any).error.code,code);};
const money=async(u:string,kind='wallet')=>getBalance({db:pool as any,config:DEFAULTS,rng:Math.random,requestId:''},world,kind==='bank'?bank(users[u].id):wallet(users[u].id));
const held=async(u:string,key:string)=>(await q('SELECT s.* FROM inventory_stacks s JOIN items i ON i.id=s.item_id WHERE s.character_id=$1 AND i.item_key=$2',[users[u].id,key]))[0];
async function stock(u:string,key:string,qty:number,condition=100,metadata:object={}){
  await q('INSERT INTO inventory_stacks(character_id,item_id,quantity,condition_percent,metadata) SELECT $1,id,$3,$4,$5 FROM items WHERE world_id=$6 AND item_key=$2',[users[u].id,key,qty,condition,metadata,world]);
}
before(async()=>{
  await admin.query('CREATE DATABASE '+dbName);
  pool=new pg.Pool({database:dbName});
  for(const f of readdirSync(new URL('../db/',import.meta.url)).sort())await pool.query(readFileSync(new URL('../db/'+f,import.meta.url),'utf8'));
  world=await seed(pool);city=(await q('SELECT id FROM cities WHERE world_id=$1',[world]))[0].id;
  downtown=(await q("SELECT id FROM districts WHERE city_id=$1 AND slug='downtown'",[city]))[0].id;
  await q("UPDATE worlds SET config=config||'{\"rateLimitMax\":10000}'::jsonb WHERE id=$1",[world]);
  for(const u of ['sellerone','sellertwo','buyerone','buyertwo','broke']){
    const reply=await say(u,u==='sellerone'?'?hustle':'?join',u==='sellerone'?'Ricky':u);
    assert.ok(reply?.ok);assert.ok(reply?.welcome);
    const row=(await q('SELECT c.id,c.account_id AS account FROM characters c JOIN platform_identities p ON p.account_id=c.account_id WHERE p.provider=$1 AND p.provider_user_id=$2',[ 'stumblechat',u ]))[0];users[u]=row;
    await q('UPDATE characters SET district_id=$2 WHERE id=$1',[row.id,downtown]);
  }
});
after(async()=>{if(pool){await pool.end();await admin.query('DROP DATABASE '+dbName);}await admin.end();});
test('migration, onboarding, reservations, bulk sales, direct payments and rollback',async()=>{
  assert.equal((await q("SELECT count(*)::int AS n FROM businesses WHERE city_id=$1 AND district_id=$2 AND business_key='street-market'",[city,downtown]))[0].n,1);
  assert.equal((await q('SELECT session_nick FROM characters WHERE id=$1',[users.sellerone.id]))[0].session_nick,'Ricky');
  await stock('sellerone','coffee',3);await stock('sellertwo','coffee',2);
  const a=await ok('sellerone','?sell coffee 20.99 3'),b=await ok('sellertwo','?sell coffee 20 2');
  assert.equal(a.price,20);assert.equal(a.quantity,3);assert.notEqual(a.code,b.code);
  assert.equal((await held('sellerone','coffee')).quantity,3);
  await reject('sellerone','?use coffee','ITEM_ON_SALE');
  const board=await ok('buyerone','?market');assert.equal(board.listings.length,2);
  const before=await money('sellertwo'),buyer=await money('buyerone');
  const picked=await run('buyerone','?market take coffee 20',randomUUID(),()=>.99);
  assert.ok(picked.success);assert.equal((picked as any).data.code,b.code);
  assert.equal(await money('sellertwo'),before+20);assert.equal(await money('buyerone'),buyer-20);
  assert.equal((await held('sellertwo','coffee')).quantity,1);
  assert.equal((await q('SELECT quantity FROM player_trade_offers WHERE code=$1 AND status=\'open\'',[b.code]))[0].quantity,1);
  const request=randomUUID();const first=await run('buyerone','?market buy '+b.code,request),replay=await run('buyerone','?market buy '+b.code,request);
  assert.ok(first.success);assert.deepEqual(first,replay);assert.equal(await money('sellertwo'),before+40);
  await reject('buyertwo','?market buy '+b.code,'LISTING_NOT_FOUND');
  await ok('sellerone','?market cancel '+a.code);
  assert.equal((await held('sellerone','coffee')).quantity,3);
  await ok('sellerone','?gift item buyerone coffee');
  assert.equal((await held('sellerone','coffee')).quantity,2);
  await stock('sellerone','jacket',1,70,{upgrade:'lining'});
  const listing=await ok('sellerone','?sell jacket 50');
  await reject('sellerone','?equip jacket','ITEM_ON_SALE');
  // Drain broke's available money without touching inventory.
  await ok('broke','?deposit '+await money('broke'));
  await reject('broke','?market buy '+listing.code,'INSUFFICIENT_FUNDS');
  assert.equal((await held('sellerone','jacket')).condition_percent,70);
  const cash=await money('sellerone');
  const results=await Promise.all([run('buyerone','?market buy '+listing.code),run('buyertwo','?market buy '+listing.code)]);
  assert.equal(results.filter(r=>r.success).length,1);assert.equal(await money('sellerone'),cash+50);
  const winner=results[0].success?'buyerone':'buyertwo';
  const used=await held(winner,'jacket');assert.equal(used.condition_percent,70);assert.deepEqual(used.metadata,{upgrade:'lining'});
  assert.equal((await q("SELECT count(*)::int AS n FROM market_purchases"))[0].n,3);
  await ok(winner,'?equip jacket');
  const hp=(await q('SELECT max_health,health,base_max_health FROM characters WHERE id=$1',[users[winner].id]))[0];assert.ok(hp.max_health>hp.base_max_health);
  await ok(winner,'?unequip armour');
  assert.equal((await q('SELECT max_health FROM characters WHERE id=$1',[users[winner].id]))[0].max_health,hp.base_max_health);
  await ok('sellerone','?deposit 100');const bankBefore=await money('buyerone','bank');await ok('sellerone','?transfer @buyerone 25.9');assert.equal(await money('buyerone','bank'),bankBefore+25);
  const ricky=await money('sellerone');await ok('buyerone','?gift Ricky 10');assert.equal(await money('sellerone'),ricky+10);
  await q("INSERT INTO short_code_cursor(kind,scope,last_code) VALUES('trade',$1,100) ON CONFLICT(kind,scope) DO UPDATE SET last_code=100",[city]);
  const c=await ok('sellerone','?sell coffee 10');assert.equal(c.code,1);
  await q("UPDATE short_code_cursor SET last_code=100 WHERE kind='trade' AND scope=$1",[city]);
  await stock('sellertwo','coffee',1);
  const d=await ok('sellertwo','?sell coffee 10');assert.equal(d.code,2);
});
