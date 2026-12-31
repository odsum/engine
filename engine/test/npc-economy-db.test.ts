// Real PostgreSQL integration: creates and drops only a disposable test database.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {seed} from '../src/seed.ts';
import {transaction} from '../src/db.ts';
import {DEFAULTS} from '../src/config.ts';
import {advanceNpcEconomy} from '../src/npc-economy.ts';
import {balance,bank,wallet} from '../src/core.ts';
test('an NPC earns, buys a home and security, equips and stores real valuables; capital is not repeated',async()=>{
 const dbName='npc_economy_test_'+process.pid;
 const admin=new pg.Pool({database:'postgres',connectionTimeoutMillis:3000});
 let pool:pg.Pool|undefined;
 try{
  await admin.query('CREATE DATABASE '+dbName);
  pool=new pg.Pool({database:dbName});
  for(const f of readdirSync(new URL('../db/',import.meta.url)).sort()){
   await pool.query(readFileSync(new URL('../db/'+f,import.meta.url),'utf8'));
  }
  const world=await seed(pool);
  const {rows:[npc]}=await pool.query("SELECT * FROM characters WHERE world_id=$1 AND npc_role='kingpin' ORDER BY level DESC LIMIT 1",[world]);
  assert.ok(npc);
  for(let i=0;i<35;i++)await transaction(pool,db=>advanceNpcEconomy({db,config:DEFAULTS,rng:()=>0,requestId:randomUUID()},npc.city_id,[npc]));
  const {rows:[state]}=await pool.query('SELECT * FROM npc_economy_state WHERE character_id=$1',[npc.id]);
  assert.ok(state.last_action_at);
  const {rows:[deed]}=await pool.query('SELECT * FROM property_deeds WHERE character_id=$1 AND is_home',[npc.id]);
  assert.ok(deed);assert.equal(deed.alarm_installed,true);
  const {rows:[count]}=await pool.query("SELECT count(*)::int AS n FROM financial_transactions WHERE world_id=$1 AND transaction_type='npc.initial.capital'",[world]);
  assert.equal(count.n,1);
  const {rows:[gear]}=await pool.query("SELECT count(*)::int AS n FROM equipment_slots WHERE character_id=$1",[npc.id]);assert.ok(gear.n>=2);
  const {rows:[vault]}=await pool.query('SELECT count(*)::int AS n FROM home_vault_items WHERE deed_id=$1',[deed.id]);assert.ok(vault.n>=1);
  await transaction(pool,async db=>{const w={db,config:DEFAULTS,rng:()=>0,requestId:randomUUID()};assert.ok(await balance(w,world,bank(npc.id))>=0);assert.ok(await balance(w,world,wallet(npc.id))>=0);});
 }finally{if(pool){await pool.end();await admin.query('DROP DATABASE '+dbName);}await admin.end();}
});
