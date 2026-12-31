import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parse} from '../src/commands.ts';
import {canUsePublicTransport} from '../src/relay-policy.ts';
import {toText} from '../src/format.ts';
import {vaultChance} from '../src/handlers/raids.ts';
import {chooseValuable,storeValuable,requireCombatSpace,requireValuableSpace,receiveValuable,lootDestination,freeVault,mugValuable,robberyCandidates,activateReserve,vaultLimit} from '../src/valuables.ts';
import {DEFAULTS} from '../src/config.ts';
test('luxury and food catalogue codes, legal metadata, Gilded and food-shop inventory',()=>{
 const load=(f:string,marker:string)=>JSON.parse(readFileSync(new URL('../db/'+f,import.meta.url),'utf8').split(marker)[1]);
 const a=load('019_luxury_and_vault.sql','$luxury$'),b=load('020_food_and_energy.sql','$food$');
 assert.deepEqual([...a.ITEMS,...b.ITEMS].map(i=>i.shortcut),[30,31,32,33,34,35,36,37,38,39]);
 assert.equal(a.BUSINESSES[0].district,'downtown');
 assert.equal(a.ITEMS.every(i=>i.meta.valuable&&!i.meta.attack&&!i.meta.defence),true);
 assert.equal(a.BUSINESSES[0].sells.length,6);
 assert.ok(b.SHOPS.diner.includes('rush-energy')&&b.SHOPS.grocery.includes('rush-energy'));
 assert.deepEqual(b.ITEMS[0].meta,{energyDrink:true,heal:12,crash:5,boostSeconds:90});
});
test('vault checks are bounded, improve with game skill, and harder homes are harder',()=>{
 assert.ok(vaultChance(3,3,40)>vaultChance(3,1,40));
 assert.ok(vaultChance(3,3,80)<vaultChance(3,3,20));
 assert.ok(vaultChance(999,99,0)<=.9);
 assert.ok(vaultChance(1,1,100)>=.1);
 assert.equal(chooseValuable(['a','b'],0),'a');
 assert.equal(chooseValuable(['a','b'],.99),'b');
 assert.equal(chooseValuable([],0),undefined);
});
test('vault commands use configurable prefix and private transport; failure clearly says no loot',()=>{
 assert.equal(parse('?vault store #31').params.item,'31');
 assert.equal(parse('?vault take Gold Watch').params.item,'Gold Watch');
 assert.equal(canUsePublicTransport('?vault store 31'),false);
 assert.equal(canUsePublicTransport('?vault take 31'),false);
 assert.match(toText({success:true,action:'heist.house',data:{kind:'home',target:'Player',status:'success',vaultOpened:false,total:0}},'$'),/Vault stayed locked/);
 assert.match(toText({success:true,action:'item.use',data:{item:'Rush Energy',health:82,energy:{gained:12,crash:5,seconds:90}}},'$'),/boost fades over 90s/);
});
test('vault refuses equipped luxury before any removal',async()=>{
 const calls:string[]=[];const w={config:DEFAULTS,rng:()=>0,requestId:'',db:{query:async(sql:string)=>{calls.push(sql);return {rows:[{quantity:1,id:'a'}]};}}};
 await assert.rejects(storeValuable(w as any,'p','d',{id:'i',metadata:{valuable:true}}),{code:'UNEQUIP_FIRST'});
 assert.equal(calls.length,2);
 assert.ok(calls.filter(s=>!s.startsWith('SELECT')).every(s=>s.includes('cooldowns')));
});
test('quick buy checks both private offers and pawn lots in the current city',async()=>{
 const {quickBuy}=await import('../src/handlers/trade.ts');
 const calls:{sql:string,args:unknown[]}[]=[];
 const ctx={config:DEFAULTS,rng:()=>0,requestId:'',character:{id:'buyer',world_id:'world',city_id:'city',district_id:'downtown'},db:{query:async(sql:string,args:unknown[])=>{
  calls.push({sql,args});if(sql.includes('FROM businesses'))return {rows:[{id:'market'}]};
  if(sql.includes('SELECT * FROM items'))return {rows:[{id:'watch'}]};
  return {rows:[]};
 }}};
 await assert.rejects(quickBuy(ctx as any,{item:'steel-watch',max_price:90}),{code:'LISTING_NOT_FOUND'});
 const pawn=calls.find(q=>q.sql.includes('FROM pawn_stock'));
 assert.deepEqual(pawn?.args,['city','watch',90]);
});

test('carried combat capacity needs a working carrier for one spare of each',async()=>{
 const seen:string[]=[];let n=0,carrier=false;
 const w={db:{query:async(sql:string)=>{seen.push(sql);return {rows:sql.includes('sum(s.quantity)')?[{n}]:carrier?[{ok:1}]:[]};}}};
 for(const slot of ['weapon','armour']){
   carrier=false;n=0;await requireCombatSpace(w as any,'p',{metadata:{slot}});
   n=1;await assert.rejects(requireCombatSpace(w as any,'p',{metadata:{slot}}),{code:'COMBAT_BAG_FULL'});
   carrier=true;await requireCombatSpace(w as any,'p',{metadata:{slot}});
   n=2;await assert.rejects(requireCombatSpace(w as any,'p',{metadata:{slot}}),{code:'COMBAT_BAG_FULL'});
 }
 assert.ok(seen.some(s=>s.includes('sum(s.quantity)')));
 const count=seen.length;await requireCombatSpace(w as any,'p',{metadata:{slot:'utility'}});assert.equal(seen.length,count);
});
test('vault sizes obey property and world cap; first mug protects reserves and luxury',()=>{
 assert.equal(vaultLimit({config:DEFAULTS} as any,3),3);
 assert.equal(vaultLimit({config:DEFAULTS} as any,8),8);
 assert.equal(vaultLimit({config:{...DEFAULTS,propertyVaultSlots:2}} as any,8),2);
 const weapon={equipped:true,item_definition:{slot:'weapon'}},reserve={equipped:false,item_definition:{slot:'weapon'}},lux={equipped:true,item_definition:{valuable:true}};
 assert.deepEqual(robberyCandidates([weapon,reserve,lux],false),[weapon]);
 assert.deepEqual(robberyCandidates([weapon,reserve,lux],true),[reserve,lux]);
 assert.deepEqual(robberyCandidates([reserve,lux],false),[]);
});
test('reserve equips only with a functional carrier and a usable, unlisted candidate',async()=>{
 let carrier=false;const writes:string[]=[];
 const w={db:{query:async(sql:string)=>{if(sql.startsWith('SELECT 1 FROM equipment_slots'))return {rows:carrier?[{}]:[]};if(sql.startsWith('SELECT i.id')){assert.match(sql,/condition_percent>0/);assert.match(sql,/player_trade_offers/);return {rows:[{id:'reserve'}]};}writes.push(sql);return {rows:[]};}}};
 await activateReserve(w as any,'p','weapon');assert.equal(writes.length,0);
 carrier=true;await activateReserve(w as any,'p','weapon');assert.equal(writes.length,1);assert.match(writes[0],/INSERT INTO equipment_slots/);
});
test('loot routing respects bags, the carrier, multiple property slots and existing items',async()=>{
 let home=false,carrier=false,n=1,combat=0,duplicate=false;
 let vaults=[{id:'home',name:'Loft',used:4,slots:4},{id:'second',name:'Apartment',used:1,slots:3}];
 const calls:{sql:string,args:any[]}[]=[];
 const w={config:DEFAULTS,rng:()=>0,requestId:'',db:{query:async(sql:string,args:any[])=>{
   calls.push({sql,args});
   if(sql.includes('UNION ALL'))return {rows:duplicate?[{id:'held'}]:[]};
   if(sql.startsWith('SELECT d.id FROM property_deeds'))return {rows:home?[{id:'home'}]:[]};
   if(sql.includes('COALESCE(sum(s.quantity)'))return {rows:[{n:sql.includes("i.metadata->>'slot'=$2")?combat:n}]};
   if(sql.startsWith('SELECT 1 FROM equipment_slots'))return {rows:carrier?[{ok:1}]:[]};
   if(sql.startsWith('SELECT i.*,s.id AS stack_id'))return {rows:[]};
   if(sql.startsWith('SELECT d.id,d.is_home'))return {rows:home?vaults:[]};
   if(sql.startsWith('SELECT v.deed_id'))return {rows:[]};
   if(sql.startsWith('INSERT INTO inventory_stacks'))return {rows:[{quantity:1,max:1}]};
   return {rows:[]};
 }}};
 const watch={id:'watch',metadata:{valuable:true}},bat={id:'bat',metadata:{slot:'weapon'}};
 await assert.rejects(lootDestination(w as any,'p',watch),{code:'LUXURY_BAG_FULL'});
 n=0;assert.equal(await lootDestination(w as any,'p',watch),null);
 assert.equal(await lootDestination(w as any,'p',bat),null);
 combat=2;await assert.rejects(lootDestination(w as any,'p',bat),{code:'COMBAT_BAG_FULL'});
 home=true;vaults[0].used=3;assert.equal((await lootDestination(w as any,'p',bat)).id,'home');vaults[0].used=4;
 assert.equal((await lootDestination(w as any,'p',bat)).id,'second');
 assert.equal((await lootDestination(w as any,'p',watch)).id,'second');
 await receiveValuable(w as any,'p',watch,{condition_percent:72,metadata:{upgrade:'test'}});
 assert.deepEqual(calls.find(x=>x.sql.startsWith('INSERT INTO home_vault_items'))?.args,['second','watch',72,{upgrade:'test'}]);
 carrier=true;assert.equal(await lootDestination(w as any,'p',watch),null);
 carrier=false;vaults[1].used=3;
 await assert.rejects(lootDestination(w as any,'p',watch),{code:'VAULT_FULL'});
 await assert.rejects(lootDestination(w as any,'p',bat),{code:'COMBAT_BAG_FULL'});
 duplicate=true;await assert.rejects(lootDestination(w as any,'p',bat),{code:'ALREADY_OWNED'});
});
test('a successful robbery with no room leaves the victim item and reservation intact',async()=>{
 const calls:string[]=[];
 const w={config:DEFAULTS,rng:()=>0,requestId:'',db:{query:async(sql:string)=>{
   calls.push(sql);
   if(sql.startsWith('SELECT s.*,i.name'))return {rows:[{item_id:'bat',name:'Bat',item_definition:{slot:'weapon'},equipped:true,condition_percent:50,metadata:{upgrade:'grip'}}]};
   if(sql.includes('COALESCE(sum(s.quantity)'))return {rows:[{n:2}]};
   return {rows:[]};
 }}};
 assert.equal(await mugValuable(w as any,'victim','robber'),undefined);
 assert.ok(calls.filter(s=>!s.startsWith('SELECT')).every(s=>s.includes('cooldowns')));
});
