// Disposable PostgreSQL database; requires CREATEDB. Never point at production.
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {seed} from '../src/seed.ts';
import {handleMessage} from '../src/chat.ts';
import {execute} from '../src/engine.ts';
import {transfer,bank,system} from '../src/core.ts';
import {DEFAULTS} from '../src/config.ts';
const name='vehicles_test_'+process.pid;
const admin=new pg.Pool({database:'postgres'});
let pool:pg.Pool,world:string,city:string;
const q=async(sql:string,args:unknown[]=[]) => (await pool.query(sql,args)).rows;
before(async()=>{
 await admin.query('CREATE DATABASE '+name);pool=new pg.Pool({database:name});
 for(const f of readdirSync(new URL('../db/',import.meta.url)).sort())await pool.query(readFileSync(new URL('../db/'+f,import.meta.url),'utf8'));
 world=await seed(pool);city=(await q('SELECT id FROM cities WHERE world_id=$1',[world]))[0].id;
});
after(async()=>{if(pool){await pool.end();await admin.query('DROP DATABASE '+name);}await admin.end();});
test('dealership stock is city-scoped and not reset by seeding; cars are parked, sold and not ordinary inventory',async()=>{
 const dealer=(await q("SELECT * FROM businesses WHERE city_id=$1 AND business_key='dealership'",[city]))[0];
 assert.ok(dealer?.district_id);
 assert.equal((await q('SELECT count(*)::int n FROM business_inventory WHERE business_id=$1',[dealer.id]))[0].n,4);
 await seed(pool);assert.equal((await q("SELECT id FROM businesses WHERE city_id=$1 AND business_key='dealership'",[city]))[0].id,dealer.id);
 await seed(pool,'main','other-room','Another City');
 assert.equal((await q("SELECT count(*)::int n FROM businesses WHERE world_id=$1 AND business_key='dealership'",[world]))[0].n,2);
 const joined=await handleMessage(pool,world,{provider:'stumblechat',userId:'driver',nickname:'Driver',text:'?join',messageId:randomUUID()},{cityId:city});
 assert.ok(joined?.ok);
 const c=(await q("SELECT c.id,c.account_id FROM characters c JOIN platform_identities p ON c.account_id=p.account_id WHERE p.provider_user_id='driver'"))[0];
 await q('UPDATE characters SET level=8,district_id=$2 WHERE id=$1',[c.id,dealer.district_id]);
 await transfer({db:pool as any,config:DEFAULTS,rng:Math.random,requestId:''},world,'test.funds',system('test'),bank(c.id),10000);
 const run=(input:string)=>execute(pool,{accountId:c.account_id,worldId:world,input,requestId:randomUUID()});
 const nohome=await run('?car buy 60');assert.equal(nohome.success,false);assert.equal((nohome as any).error.code,'NO_HOME');
 // Provision a valid home using API, not a synthetic deed.
 const p=(await q('SELECT shortcut,district_slug FROM property_definitions WHERE world_id=$1 ORDER BY price_minor LIMIT 1',[world]))[0];
 await q('UPDATE characters SET district_id=(SELECT id FROM districts WHERE city_id=$2 AND slug=$3) WHERE id=$1',[c.id,city,p.district_slug]);
 const prop=await run('?property buy '+p.shortcut);assert.ok(prop.success,JSON.stringify(prop));
 await q('UPDATE characters SET district_id=$2 WHERE id=$1',[c.id,dealer.district_id]);
 const bought=await run('?car buy 60');assert.ok(bought.success,JSON.stringify(bought));
 const v=(bought as any).data;assert.equal(v.code,1);
 assert.equal((await q('SELECT count(*)::int n FROM owned_vehicles WHERE character_id=$1',[c.id]))[0].n,1);
 assert.equal((await q("SELECT count(*)::int n FROM inventory_stacks s JOIN items i ON i.id=s.item_id WHERE s.character_id=$1 AND i.metadata @> '{\"vehicle\":true}'",[c.id]))[0].n,0);
 const sold=await run('?car sell 1');assert.ok(sold.success,JSON.stringify(sold));
 assert.equal((await q('SELECT count(*)::int n FROM owned_vehicles WHERE character_id=$1',[c.id]))[0].n,0);
});
