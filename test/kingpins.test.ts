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
 const rows=[{username:'alice',name:'Alice',level:5,health:64,district:{slug:'market',name:'Little Italy'},status:'active'}];
 const db={query:async(sql:string,args:any[])=>{assert.deepEqual(args,['world','city','sc',['alice']]);assert.match(sql,/c.city_id=\$2/);assert.match(sql,/p.provider_user_id=ANY/);assert.match(sql,/c.health\*100/);assert.doesNotMatch(sql,/wallet|inventory|bank/);return {rows};}};
 assert.deepEqual(await roomLevels(db as any,'world','city','sc',['alice']),rows);
 assert.deepEqual(await roomLevels(db as any,'world','city','sc',[]),[]);
});
