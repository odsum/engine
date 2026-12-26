import {test} from 'node:test';
import assert from 'node:assert/strict';
import {affinityWeight,relationship,remember} from '../src/relationships.ts';
import {DEFAULTS} from '../src/config.ts';
test('relationships change from hostile to friendly and influence future encounters',()=>{
  assert.deepEqual([-100,-20,-19,0,1,24,25,100].map(relationship),['enemy','enemy','wary','neutral','familiar','familiar','friend','friend']);
  assert.ok(affinityWeight(-25)>affinityWeight(0));assert.ok(affinityWeight(25)<affinityWeight(0));
});
test('memory writes are bounded, use atomic upsert and explicitly type PostgreSQL parameters',async()=>{
  let call:any;
  const db={query:async(sql:string,args:any[])=>{call={sql,args};return {rows:[{affinity:-25,encounters:1,hostile_encounters:1}]};}};
  const got=await remember({db:db as any,config:DEFAULTS,rng:Math.random,requestId:''},'npc','player','mug');
  assert.equal(got.relationship,'enemy');assert.deepEqual(call.args,['npc','player',-25,'mug',300]);
  assert.match(call.sql,/ON CONFLICT\(npc_character_id,other_character_id\)/);
  assert.match(call.sql,/LEAST\(100/);assert.match(call.sql,/\$3::int/);assert.match(call.sql,/\$4::text/);
  assert.match(call.sql,/r.last_talk_at<=now\(\)-make_interval/);
});
