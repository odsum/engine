import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULTS} from '../src/config.ts';
import {npcCapital,npcPurchase,availableBudget} from '../src/npc-economy.ts';
test('initial wealth is role-specific and configured; keep a reserve',()=>{
 assert.equal(npcCapital('kingpin',DEFAULTS),4500);assert.equal(npcCapital('boss',DEFAULTS),1800);
 assert.equal(npcCapital('police',DEFAULTS),350);assert.equal(npcCapital('resident',DEFAULTS),0);
 assert.equal(availableBudget(30,500,100),430);assert.equal(availableBudget(0,10,100),0);
});
test('NPC shops prioritize defensive gear, avoid illegal purchases and reserve valuables for adequate levels or home storage',()=>{
 const vest={key:'vest',price:150,metadata:{slot:'armour',defence:4,level:2}};
 const watch={key:'watch',price:80,metadata:{slot:'accessory',valuable:true}};
 const chain={key:'chain',price:160,metadata:{slot:'accessory',valuable:true}};
 const illegal={key:'gun',price:10,metadata:{slot:'weapon',attack:50,illegal:true}};
 const offers=[watch,chain,illegal,vest];
 assert.equal(npcPurchase(offers,[],false,2,200),vest);
 assert.equal(npcPurchase(offers,[],false,1,200),null);
 const held=[{slot:'armour',equipped:true,condition_percent:100},{slot:'accessory',equipped:true}];
 assert.equal(npcPurchase(offers,held,false,5,200),null);
 assert.equal(npcPurchase(offers,held,true,5,200),chain);
 assert.equal(npcPurchase(offers,held,true,5,100),watch);
});
