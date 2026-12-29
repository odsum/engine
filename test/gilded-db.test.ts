// PostgreSQL integration: disposable database, never production. Requires CREATEDB.
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {seed} from '../src/seed.ts';
import {handleMessage} from '../src/chat.ts';
import {execute} from '../src/engine.ts';
import {balance as getBalance,bank,wallet,system,transfer} from '../src/core.ts';
import {settleEffects} from '../src/gear.ts';
import {DEFAULTS} from '../src/config.ts';
const dbName='gilded_test_'+process.pid;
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
  for(const u of ['owner','raider','shopper','pawnbuyer','mugger']){
    const reply=await say(u,'?join',u);
    assert.ok(reply?.ok);assert.ok(reply?.welcome);
    const row=(await q('SELECT c.id,c.account_id AS account FROM characters c JOIN platform_identities p ON p.account_id=c.account_id WHERE p.provider=$1 AND p.provider_user_id=$2',[ 'stumblechat',u ]))[0];users[u]=row;
    await q('UPDATE characters SET district_id=$2 WHERE id=$1',[row.id,downtown]);
  }
});
after(async()=>{if(pool){await pool.end();await admin.query('DROP DATABASE '+dbName);}await admin.end();});

const context=()=>({db:pool as any,config:DEFAULTS,rng:()=>0,requestId:randomUUID()});
const fund=async(u:string,amount:number,toBank=false)=>transfer(context(),world,'test.fund',system('test'),toBank?bank(users[u].id):wallet(users[u].id),amount);
const move=async(u:string,d:string)=>q("UPDATE characters SET district_id=(SELECT id FROM districts WHERE city_id=$2 AND slug=$3),level=3 WHERE id=$1",[users[u].id,city,d]);
const vaultHeld=async(u:string,key:string)=>(await q('SELECT v.* FROM home_vault_items v JOIN property_deeds d ON d.id=v.deed_id JOIN items i ON i.id=v.item_id WHERE d.character_id=$1 AND i.item_key=$2',[users[u].id,key]))[0];
test('new catalogue, pawn transfer preserves condition and uses the shared code pool',async()=>{
 assert.equal((await q("SELECT count(*)::int n FROM business_inventory bi JOIN businesses b ON b.id=bi.business_id WHERE b.city_id=$1 AND b.business_key='gilded'",[city]))[0].n,6);
 await fund('shopper',2000);await fund('pawnbuyer',2000);
 await ok('shopper','?buy 31');
 await q("UPDATE inventory_stacks SET condition_percent=70 WHERE character_id=$1 AND item_id=(SELECT id FROM items WHERE world_id=$2 AND item_key='gold-watch')",[users.shopper.id,world]);
 await ok('shopper','?equip 31');await reject('shopper','?pawn 31','UNEQUIP_FIRST');
 await ok('shopper','?unequip 31');
 const before=await money('shopper');const sale=await ok('shopper','?pawn 31');
 assert.equal(sale.paid,106);assert.equal(await money('shopper'),before+sale.paid);assert.equal(await held('shopper','gold-watch'),undefined);
 await stock('owner','steel-watch',1);const own=await ok('owner','?sell 30 50');assert.notEqual(own.code,sale.code);
 const board=await ok('pawnbuyer','?market');assert.ok(board.listings.some((i:any)=>i.code===sale.code&&i.pawn&&i.condition===70));
 const r=await ok('pawnbuyer','?market buy '+sale.code);assert.equal(r.condition,70);
 assert.equal((await held('pawnbuyer','gold-watch')).condition_percent,70);
 await reject('shopper','?market buy '+sale.code,'LISTING_NOT_FOUND');
 await ok('owner','?market cancel '+own.code);
});
test('vault storage requires home and unequipped ownership, blocked sales, failed and successful vault checks, theft and conservation',async()=>{
 await reject('owner','?vault store 30','NO_HOME');
 await fund('owner',3000,true);await move('owner','market');await move('raider','market');
 await ok('owner','?property buy 1');await ok('owner','?equip 30');await reject('owner','?vault store 30','UNEQUIP_FIRST');
 await ok('owner','?unequip accessory');await ok('owner','?vault store 30');
 assert.equal(await held('owner','steel-watch'),undefined);assert.ok(await vaultHeld('owner','steel-watch'));
 await reject('owner','?property sell 1','VAULT_NOT_EMPTY');
 await ok('owner','?vault take 30');assert.ok(await held('owner','steel-watch'));
 await ok('owner','?vault store 30');
 const failRolls=[0,.99];const failed=await run('raider','?heist owner',randomUUID(),()=>failRolls.shift()??0);
 assert.ok(failed.success,JSON.stringify(failed));assert.equal((failed as any).data.vaultOpened,false);assert.ok(await vaultHeld('owner','steel-watch'));
 await q('DELETE FROM cooldowns WHERE character_id=ANY($1::uuid[])',[[users.owner.id,users.raider.id]]);
 await q('UPDATE property_deeds SET raid_ready_at=NULL WHERE character_id=$1',[users.owner.id]);
 const won=await ok('raider','?heist owner');assert.equal(won.vaultOpened,true);assert.equal(won.loot,'Steel Watch');
 assert.equal(await vaultHeld('owner','steel-watch'),undefined);assert.ok(await held('raider','steel-watch'));
 await move('mugger','market');await stock('owner','signet-ring',1,64);await ok('owner','?equip 33');
 const robbery=await ok('mugger','?mug owner');assert.equal(robbery.valuable,'Signet Ring');
 assert.equal(await held('owner','signet-ring'),undefined);assert.equal((await held('mugger','signet-ring')).condition_percent,64);
});
test('energy boost cannot stack, expires once, and food restores capped HP',async()=>{
 await move('shopper','downtown');await q('UPDATE characters SET health=50 WHERE id=$1',[users.shopper.id]);
 await ok('shopper','?buy 36 2');await ok('shopper','?buy 37');
 const first=await ok('shopper','?use 36');assert.equal(first.health,62);assert.equal(first.energy.crash,5);
 await reject('shopper','?use 36','EFFECT_ACTIVE');
 await q("UPDATE active_effects SET ends_at=now()-interval '1 second',blocked_until=now()-interval '1 second' WHERE character_id=$1",[users.shopper.id]);
 await settleEffects(context(),world);await settleEffects(context(),world);
 assert.equal((await q('SELECT health FROM characters WHERE id=$1',[users.shopper.id]))[0].health,57);
 const food=await ok('shopper','?use 37');assert.equal(food.health,77);
});
