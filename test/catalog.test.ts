import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadCatalog,EMPTY_CATALOG} from '../src/catalog.ts';
import {toText} from '../src/format.ts';
import {presentation} from '../src/presentation.ts';
import {DEFAULTS} from '../src/config.ts';
import {parse} from '../src/commands.ts';
import {rentWindow} from '../src/handlers/estate.ts';
import {districtBail} from '../src/sentencing.ts';

test('installer blueprint is complete and matches rule fallbacks',()=>{
  const sql=readFileSync(new URL('../db/014_database_catalog.sql',import.meta.url),'utf8');
  const data=JSON.parse(sql.split('$blueprint$')[1]);
  const migration=readFileSync(new URL('../db/015_npc_relationships.sql',import.meta.url),'utf8');
  assert.match(migration,/jsonb_build_object\('npcTalkCooldownSeconds',300\)/);
  const homeMigration=readFileSync(new URL('../db/016_home_market_raids.sql',import.meta.url),'utf8');
  const defaults=homeMigration.match(/UPDATE worlds SET config=jsonb_build_object\(([\s\S]*?)\)\|\|config/);
  assert.ok(defaults);
  const pairs=[...defaults[1].matchAll(/'([a-zA-Z0-9]+)',(\d+)/g)].map(m=>[m[1],Number(m[2])]);
  const added=Object.fromEntries(pairs);
  const economyMigration=readFileSync(new URL('../db/021_npc_economy.sql',import.meta.url),'utf8');
  const npcDefaults=economyMigration.match(/UPDATE worlds SET config=jsonb_build_object\(([\s\S]*?)\)\|\|config/);
  assert.ok(npcDefaults);
  const npcAdded=Object.fromEntries([...npcDefaults[1].matchAll(/'([a-zA-Z0-9]+)',(true|false|\d+)/g)].map(m=>[m[1],m[2]==='true'?true:m[2]==='false'?false:Number(m[2])]));
  assert.deepEqual({...data.DEFAULTS,npcTalkCooldownSeconds:300,...added,...npcAdded,policeCaseSeconds:300,policeBankCaseSeconds:900,policeRepeatCaseSeconds:900,policeRepeatWindowSeconds:1800,policeStationDistrict:"downtown"},DEFAULTS);
  assert.equal(new Set(data.ITEMS.map(i=>i.shortcut)).size,data.ITEMS.length);
  assert.equal(new Set(data.DISTRICTS.map(d=>d.shortcut)).size,data.DISTRICTS.length);
  for(const j of data.JOBS)assert.ok(data.SKILLS.some(s=>s.key===j.skill));
  for(const m of data.MISSIONS)assert.ok(data.NPCS.some(n=>n.name===m.boss));
  for(const p of data.PROPERTIES)assert.ok(data.DISTRICTS.some(d=>d.slug===p.district));
});
test('live catalogue drives chat hints and stable art keys independently of starter content',()=>{
  const live={...EMPTY_CATALOG,ITEMS:[{key:'coffee',name:'New Espresso',shortcut:91,emoji:'☕'}],NPCS:[{name:'New Boss',artKey:'mama-rosalia'}],DISTRICTS:[{slug:'market',name:'New Market',shortcut:92}]};
  assert.match(toText({success:true,action:'shop.list',data:{goods:[{key:'coffee',name:'New Espresso',price:50,stock:2,shop:'Store'}]}},'$',live),/\$buy 91/);
  assert.match(toText({success:true,action:'city.map',data:{city:'City',districts:[{slug:'market',name:'New Market',places:'Store'}]}},'$',live),/\$go 92/);
  assert.deepEqual(presentation({success:true,action:'npc.talk',data:{name:'New Boss'}},live),{primary:{kind:'npc',key:'mama-rosalia'}});
  assert.equal(parse('?buy 91').params.item,'91');
  assert.equal(rentWindow(new Date(0),new Date(8*3600000),24,2).amount,48);
  assert.equal(districtBail(150,'market',200),300);
});
test('catalogue loader keeps world and city scoped, reads a fresh statement each time',async()=>{
  const calls:any[]=[];const db={query:async(sql:string,args:any[])=>{calls.push(args);assert.match(sql,/c.world_id=\$1 AND c.id=\$2/);return {rows:[{catalog:{...EMPTY_CATALOG,CITY:{name:'City '+calls.length}}}]};}};
  assert.equal((await loadCatalog(db as any,'world','city')).CITY?.name,'City 1');
  assert.equal((await loadCatalog(db as any,'world','city')).CITY?.name,'City 2');
  assert.deepEqual(calls,[['world','city'],['world','city']]);
});
