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
import {panelState} from '../src/panel-state.ts';
import {settleEffects,spendEnergy,wear} from '../src/gear.ts';
import {DEFAULTS} from '../src/config.ts';
import {mugValuable} from '../src/valuables.ts';
import {transaction} from '../src/db.ts';
import {lockWorld} from '../src/engine.ts';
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
  for(const u of ['owner','raider','shopper','pawnbuyer','mugger','overflow','donor','reserveowner','reserverobber']){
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
 assert.equal((await q("SELECT count(*)::int n FROM business_inventory bi JOIN businesses b ON b.id=bi.business_id WHERE b.city_id=$1 AND b.business_key='gilded'",[city]))[0].n,13);
 await fund('shopper',2000);await fund('pawnbuyer',2000);
 await ok('shopper','?buy 31');
 await reject('shopper','?buy 32','LUXURY_BAG_FULL');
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
 await ok('owner','?unequip accessory');
 assert.equal(await held('owner','steel-watch'),undefined);assert.ok(await vaultHeld('owner','steel-watch'));
 await reject('owner','?property sell 1','VAULT_NOT_EMPTY');
 await reject('owner','?vault take 30','CARRIER_FULL');
 await stock('owner','shiftline-bag',1);await ok('owner','?equip shiftline-bag');
 await ok('owner','?vault take 30');assert.ok(await held('owner','steel-watch'));
 await ok('owner','?vault store 30');
 const failRolls=[0,.99];const failed=await run('raider','?heist owner',randomUUID(),()=>failRolls.shift()??0);
 assert.ok(failed.success,JSON.stringify(failed));assert.equal((failed as any).data.vaultOpened,false);assert.ok(await vaultHeld('owner','steel-watch'));
 await q('DELETE FROM cooldowns WHERE character_id=ANY($1::uuid[])',[[users.owner.id,users.raider.id]]);
 await q('UPDATE property_deeds SET raid_ready_at=NULL WHERE character_id=$1',[users.owner.id]);
 const won=await ok('raider','?heist owner');assert.equal(won.vaultOpened,true);assert.equal(won.loot,'Steel Watch');
 assert.equal(await vaultHeld('owner','steel-watch'),undefined);assert.ok(await held('raider','steel-watch'));
 await move('mugger','market');
 await q(`DELETE FROM equipment_slots WHERE character_id=$1 AND slot='weapon'`,[users.owner.id]);
 await q(`DELETE FROM inventory_stacks s USING items i WHERE s.character_id=$1 AND s.item_id=i.id AND i.metadata->>'slot' IN ('weapon','armour')`,[users.owner.id]);
 await stock('owner','signet-ring',1,64);await ok('owner','?equip 33');
 const first=await ok('mugger','?mug owner');assert.equal(first.valuable,undefined);assert.ok(await held('owner','signet-ring'));
 await q("DELETE FROM cooldowns WHERE (character_id=$1 AND action_key='valuables.victim') OR character_id=$2",[users.owner.id,users.mugger.id]);
 const robbery=await ok('mugger','?mug owner');assert.equal(robbery.valuable,'Signet Ring');
 assert.equal(await held('owner','signet-ring'),undefined);assert.equal((await held('mugger','signet-ring')).condition_percent,64);
});
test('full-health energy, gradual decay, action consumption, no crash below normal, sidebar snapshot',async()=>{
 await move('shopper','downtown');await q('UPDATE characters SET health=max_health WHERE id=$1',[users.shopper.id]);
 await ok('shopper','?buy 36 2');await ok('shopper','?buy 37');
 const first=await ok('shopper','?use 36');assert.equal(first.health,120);assert.equal(first.energy.bonus,20);
 await reject('shopper','?use 36','EFFECT_ACTIVE');
 const snapshot=await panelState(pool as any,world,city,'stumblechat','shopper');assert.equal(snapshot.profile?.health,120);
 await spendEnergy(context(),users.shopper.id,5);
 assert.equal((await q('SELECT health FROM characters WHERE id=$1',[users.shopper.id]))[0].health,115);
 await q("UPDATE active_effects SET energy_started_at=now()-interval '45 seconds',ends_at=now()+interval '45 seconds' WHERE character_id=$1",[users.shopper.id]);
 await settleEffects(context(),world);
 const mid=(await q('SELECT health FROM characters WHERE id=$1',[users.shopper.id]))[0].health;assert.ok(mid>=109&&mid<=110);
 await q("UPDATE characters SET health=88 WHERE id=$1",[users.shopper.id]);
 await q("UPDATE active_effects SET ends_at=now()-interval '1 second',blocked_until=now()-interval '1 second' WHERE character_id=$1",[users.shopper.id]);
 await settleEffects(context(),world);await settleEffects(context(),world);
 assert.equal((await q('SELECT health FROM characters WHERE id=$1',[users.shopper.id]))[0].health,88);
 const food=await ok('shopper','?use 37');assert.equal(food.health,100);
});
test('vault swap, transfer and listing preserve actual item and condition; sidebar sees new location',async()=>{
 await fund('owner',2000);await move('owner','downtown');await ok('owner','?unequip shiftline-bag');
 await ok('owner','?buy 31');await ok('owner','?buy 32');
 assert.ok(await vaultHeld('owner','gold-watch'));assert.equal(await held('owner','gold-watch'),undefined);
 await q("UPDATE home_vault_items SET condition_percent=73 WHERE deed_id=(SELECT id FROM property_deeds WHERE character_id=$1 AND is_home) AND item_id=(SELECT id FROM items WHERE world_id=$2 AND item_key='gold-watch')",[users.owner.id,world]);
 await ok('owner','?equip 31');const swap=await ok('owner','?equip 32');assert.equal(swap.swapped,'Gold Watch');assert.equal(swap.stored,true);
 assert.equal((await vaultHeld('owner','gold-watch')).condition_percent,73);assert.equal(await held('owner','gold-watch'),undefined);
 const snap=await panelState(pool as any,world,city,'stumblechat','owner');
 assert.ok(snap.home?.gear.items.some((x:any)=>x.key==='gold-chain'&&x.equipped));
 assert.ok(snap.home?.home?.valuables.some((x:any)=>x.key==='gold-watch'));
 const offer=await ok('owner','?sell 31 90');assert.ok((await ok('owner','?market')).listings.some((x:any)=>x.code===offer.code));
 await reject('owner','?equip 31','ITEM_ON_SALE');
 // Buyer has a filled luxury slot: transaction must keep listing and money intact.
 await reject('pawnbuyer','?market buy '+offer.code,'ALREADY_OWNED'); // already owns Gold Watch
 assert.ok(await vaultHeld('owner','gold-watch'));
 await ok('owner','?market cancel '+offer.code);await ok('owner','?pawn 31');
 assert.equal(await vaultHeld('owner','gold-watch'),undefined);
});

test('robbery routes combat gear to bags then multiple vaults; full storage conserves items',async()=>{
 const robber=users.overflow.id,victim=users.donor.id;
 await fund('overflow',50000,true);
 await move('overflow','market');await q('UPDATE characters SET level=20 WHERE id=$1',[robber]);
 await ok('overflow','?property buy 1');await ok('overflow','?property buy 2');
 // Reduce capacity only for this disposable test: prove spillover with two
 // slots instead of needing a dozen different catalogue items.
 const config={...DEFAULTS,propertyVaultSlots:1};
 const steal=()=>transaction(pool,async db=>{
   await lockWorld(db,world);
   return mugValuable({db,config,rng:()=>0,requestId:randomUUID()},victim,robber);
 });
 const reset=async()=>{await q("DELETE FROM cooldowns WHERE character_id=$1 AND action_key='valuables.victim'",[victim]);await q("INSERT INTO cooldowns(character_id,action_key,available_at) VALUES($1,'valuables.bag_exposed',now()+interval '30 minutes') ON CONFLICT(character_id,action_key) DO UPDATE SET available_at=EXCLUDED.available_at",[victim]);};
 for(const id of [robber,victim]){
   await q('DELETE FROM equipment_slots WHERE character_id=$1',[id]);
   await q(`DELETE FROM inventory_stacks s USING items i WHERE s.character_id=$1 AND s.item_id=i.id AND (i.metadata @> '{"valuable":true}'::jsonb OR i.metadata->>'slot' IN ('weapon','armour'))`,[id]);
 }
 await stock('overflow','shiftline-bag',1);await ok('overflow','?equip shiftline-bag');
 await stock('overflow','bat',1);await stock('donor','knife',1,83,{upgrade:'grip'});
 await q("INSERT INTO equipment_slots(character_id,slot,item_id) SELECT $1,'weapon',id FROM items WHERE world_id=$2 AND item_key='knife'",[victim,world]);
 let receipt=await steal();assert.equal(receipt?.storage,'Bag');assert.equal((await held('overflow','knife')).condition_percent,83);await reset();
 await stock('donor','baton',1,70);receipt=await steal();assert.ok(receipt&&receipt.storage!=='Bag');assert.ok(await vaultHeld('overflow','baton'));await reset();
 await stock('donor','brass-regent',1,63);receipt=await steal();assert.ok(receipt&&receipt.storage!=='Bag');assert.notEqual((await vaultHeld('overflow','baton')).deed_id,(await vaultHeld('overflow','brass-regent')).deed_id);await reset();
 await stock('donor','pistol',1,60);assert.equal(await steal(),undefined);assert.equal((await held('donor','pistol')).condition_percent,60);
 // Switching the base cannot teleport existing stored equipment.
 const original=(await vaultHeld('overflow','baton')).deed_id;
 await ok('overflow','?home 2');assert.equal((await vaultHeld('overflow','baton')).deed_id,original);
 const snapshot=await panelState(pool as any,world,city,'stumblechat','overflow');assert.equal(snapshot.home?.vaults.length,2);
 // A carrier adds a luxury item slot; stolen cash remains covered by the existing mug rules.
 await stock('donor','gold-chain',1,77);await reset();
 receipt=await steal();assert.equal(receipt?.storage,'Bag');assert.equal((await held('overflow','gold-chain')).condition_percent,77);
});

test('functional carrier automatically equips reserves after breakage and first mug protects luxury',async()=>{
 const owner=users.reserveowner.id,robber=users.reserverobber.id;
 await q('UPDATE characters SET level=20 WHERE id=$1',[owner]);
 for(const [key,condition] of [['shiftline-bag',100],['bat',5],['knife',80],['jacket',100],['vest',80],['gold-chain',77]] as const)await stock('reserveowner',key,1,condition);
 const equipped=async(slot:string)=>(await q('SELECT i.item_key FROM equipment_slots e JOIN items i ON i.id=e.item_id WHERE e.character_id=$1 AND e.slot=$2',[owner,slot]))[0]?.item_key;
 await ok('reserveowner','?equip shiftline-bag');await ok('reserveowner','?equip bat');await ok('reserveowner','?equip jacket');
 await transaction(pool,async db=>{await lockWorld(db,world);await wear({db,config:DEFAULTS,rng:()=>0,requestId:randomUUID()},owner);});
 assert.equal(await equipped('weapon'),'knife');
 assert.equal((await held('reserveowner','bat')).condition_percent,0);
 assert.equal((await held('reserveowner','gold-chain')).condition_percent,77);
 const theft=()=>transaction(pool,async db=>{await lockWorld(db,world);return mugValuable({db,config:DEFAULTS,rng:()=>0,requestId:randomUUID()},owner,robber);});
 const first=await theft();assert.ok(first);assert.ok(['Switchblade','Kevlar Trench'].includes(first.name));
 assert.ok(await held('reserveowner','gold-chain'));
 if(first.name==='Kevlar Trench')assert.equal(await equipped('armour'),'vest');
 await q("DELETE FROM cooldowns WHERE character_id=$1 AND action_key='valuables.victim'",[owner]);
 const second=await theft();assert.ok(second);assert.notEqual(first.name,second.name);
 assert.equal((await q('SELECT count(*)::int AS n FROM property_definitions WHERE world_id=$1 AND vault_slots IN (3,4,6,8)',[world]))[0].n,4);
});
