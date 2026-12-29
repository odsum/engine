import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parse} from '../src/commands.ts';
import {canUsePublicTransport} from '../src/relay-policy.ts';
import {toText} from '../src/format.ts';
import {vaultChance} from '../src/handlers/raids.ts';
import {chooseValuable,storeValuable} from '../src/valuables.ts';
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
 assert.match(toText({success:true,action:'item.use',data:{item:'Rush Energy',health:82,energy:{gained:12,crash:5,seconds:90}}},'$'),/−5 after 90s/);
});
test('vault refuses equipped luxury before any removal',async()=>{
 const calls:string[]=[];const w={config:DEFAULTS,rng:()=>0,requestId:'',db:{query:async(sql:string)=>{calls.push(sql);return {rows:[{quantity:1,id:'a'}]};}}};
 await assert.rejects(storeValuable(w as any,'p','d',{id:'i',metadata:{valuable:true}}),{code:'UNEQUIP_FIRST'});
 assert.equal(calls.length,2);
 assert.ok(calls.every(s=>s.startsWith('SELECT')));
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
