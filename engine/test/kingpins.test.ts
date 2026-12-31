import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {npcGoal} from '../src/npc.ts';
import {roomLevels} from '../src/panel-state.ts';
test('new database content has two distinct high-level kingpins, crews, valid gear and offers',()=>{
 const sql=readFileSync(new URL('../db/017_kingpins_and_arsenal.sql',import.meta.url),'utf8');
 const payload=JSON.parse(sql.split('$expansion$')[1]);const bosses=payload.NPCS.filter((n:any)=>n.role==='kingpin');
 assert.equal(bosses.length,2);assert.ok(bosses.every((n:any)=>n.level>=20));
 assert.equal(new Set(bosses.map((n:any)=>n.crew)).size,2);
 for(const n of bosses){assert.ok(payload.ITEMS.some((i:any)=>i.key===n.weapon));assert.ok(payload.MISSIONS.some((m:any)=>m.boss===n.name));}
 assert.deepEqual(payload.ITEMS.map((i:any)=>i.shortcut),[26,27,28,29]);
 assert.equal(npcGoal('kingpin',25,0,true,500),'recruit');assert.match(sql,/provision_kingpin_crews/);
});
test('public camera feed scopes health and fictional district to allowed city roster',async()=>{
 const player={username:'alice',name:'Alice',level:5,health:64,healthValue:64,maxHealth:100,district:{slug:'market',name:'Little Italy'},status:'active'};
 const rows=[
   {...player,experience:'600',base_xp:'120',growth_factor:'1'},
   {...player,username:'bob',experience:'400',base_xp:null,growth_factor:null},
   {...player,username:'carol',experience:100000,base_xp:null,growth_factor:null},
   {...player,username:'dave',experience:0,base_xp:null,growth_factor:null},
 ];
 let queries=0;
 const db={query:async(sql:string,args:any[])=>{
   queries++;
   assert.deepEqual(args,['world','city','sc',['alice','bob','carol','dave']]);
   assert.match(sql,/c.city_id=\$2/);assert.match(sql,/p.provider_user_id=ANY/);
   assert.match(sql,/effective_health\(c.health,c.max_health/);assert.match(sql,/c.experience,w.config->>'baseXp' AS base_xp/);
   assert.doesNotMatch(sql,/wallet|inventory|bank/);
   // The XP expression does not use nested SQL math (which previously
   // contained an unmatched parenthesis and failed at AS).
   assert.doesNotMatch(sql,/power\(|floor\(/);
   return {rows:rows.map(r=>({...r,health_value:64,max_health:100}))};
 }};
 assert.deepEqual(await roomLevels(db as any,'world','city','sc',['alice','bob','carol','dave']),[
   {...player,xp:100,experience:600,nextLevelAt:600},
   {...player,username:'bob',xp:36,experience:400,nextLevelAt:1118},
   {...player,username:'carol',xp:100,experience:100000,nextLevelAt:1118},
   {...player,username:'dave',xp:0,experience:0,nextLevelAt:1118},
 ]);
 assert.deepEqual(await roomLevels(db as any,'world','city','sc',[]),[]);
 assert.equal(queries,1);
});
