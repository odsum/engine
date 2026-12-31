import {test} from 'node:test';
import assert from 'node:assert/strict';
import {carChance} from '../src/handlers/vehicles.ts';
import {parse} from '../src/commands.ts';
import {stableId} from '../src/seed.ts';
import {readFileSync} from 'node:fs';

test('car encounter odds are bounded and progressively harder for more secure vehicles',()=>{
  for(const lv of [1,5,20,100]) {
    const odds=[20,35,65,85].map(s=>carChance(lv,s));
    assert.deepEqual(odds,[...odds].sort((a,b)=>b-a));
    assert.ok(odds.every(x=>x>=.08&&x<=.75));
    assert.ok(carChance(lv,85,.3)<=carChance(lv,85));
  }
});
test('vehicle and gym commands keep the simple command contract',()=>{
  assert.equal(parse('?cars').command.name,'vehicle.list');
  assert.deepEqual(parse('?car buy 60').params,{item:'60'});
  assert.deepEqual(parse('?car park 2').params,{code:2});
  assert.deepEqual(parse('?car sell 2').params,{code:2});
  assert.equal(parse('?gym').command.name,'training.gym');
});
test('room-specific dealership placement is deterministic and varies across rooms',()=>{
  const districts=['downtown','market','industrial','docks'];
  const choose=(city:string)=>[...districts].sort((a,b)=>stableId(city,a).localeCompare(stableId(city,b)))[0];
  const rooms=Array.from({length:32},(_,i)=>stableId('city','room-'+i));
  assert.ok(new Set(rooms.map(choose)).size>1);
  assert.deepEqual(rooms.map(choose),rooms.map(choose));
  const sql=readFileSync(new URL('../db/027_city_expansion.sql',import.meta.url),'utf8');
  assert.match(sql,/JOIN LATERAL \(SELECT id FROM districts WHERE city_id=c.id/);
  assert.match(sql,/WHERE b.business_key='dealership' AND i.metadata/);
});
