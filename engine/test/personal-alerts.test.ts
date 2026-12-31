import {test} from 'node:test';
import assert from 'node:assert/strict';
import {personalAlerts,PERSONAL_ALERT_TYPES} from '../src/handlers/estate.ts';
import {readFileSync} from 'node:fs';
test('personal alert history uses authenticated ID, private visibility, latest 25, and known event types',async()=>{
 const rows=[{id:'2',type:'crime.mugged',text:'You were robbed.',at:new Date()}];
 const db={query:async(sql:string,args:any[])=>{
   assert.deepEqual(args,['world-a','player-a',PERSONAL_ALERT_TYPES]);
   assert.match(sql,/world_id=\$1 AND actor_character_id=\$2/);
   assert.match(sql,/visibility='character_private'/);
   assert.match(sql,/event_type=ANY\(\$3::text\[\]\)/);
   assert.match(sql,/ORDER BY id DESC LIMIT 25/);
   assert.match(sql,/jsonb_typeof\(payload->'text'\)='string'/);
   return {rows};
 }};
 assert.deepEqual(await personalAlerts({db,character:{id:'player-a',world_id:'world-a'}} as any),rows);
 for(const t of ['home.raid.alert','crime.mugged','crime.attacked','hospital.admitted','npc.protection.retaliation'])assert.ok(PERSONAL_ALERT_TYPES.includes(t));
 const migration=readFileSync(new URL('../db/023_personal_alerts.sql',import.meta.url),'utf8');
 assert.match(migration,/CREATE INDEX IF NOT EXISTS/);assert.match(migration,/visibility='character_private'/);
 assert.doesNotMatch(migration,/DELETE FROM|DROP TABLE|TRUNCATE/i);
});
