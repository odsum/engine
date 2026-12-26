import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ITEMS,PROPERTIES} from '../src/content.ts';
import {parse} from '../src/commands.ts';
import {kitBonuses} from '../src/gear.ts';
import {conditioningBonus,skillProgress} from '../src/skills.ts';
import {COURSES} from '../src/handlers/training.ts';
import {rentWindow} from '../src/handlers/estate.ts';
import {districtBail,needsHearing,conviction} from '../src/sentencing.ts';
import {injuryReason} from '../src/hospital.ts';
import {toText} from '../src/format.ts';
import * as fixture from '../src/content.ts';
import {canUsePublicTransport} from '../src/relay-policy.ts';

test('stable numbered property, gear and recovery commands are private and parse consistently',()=>{
  assert.equal(new Set(ITEMS.map(i=>i.shortcut)).size,ITEMS.length);
  assert.equal(new Set(PROPERTIES.map(i=>i.id)).size,PROPERTIES.length);
  const commands=[['?academy','training.list',{}],['?train creative','training.train',{skill:'creative'}],['?properties','estate.list',{}],['?property buy 1','estate.buy',{property_id:1}],['?property collect','estate.collect',{}],['?property sell 1','estate.sell',{property_id:1}],['?hospital','hospital.status',{}],['?treat 21','hospital.treat',{item:'21'}],['?court','police.court',{}]] as const;
  for(const [text,action,parameters] of commands){
    const a=parse(text),b=parse({action,parameters});
    assert.equal(a.command.name,action);assert.deepEqual(a.params,b.params);
    assert.equal(canUsePublicTransport(text),false);
  }
});
test('two distinct equipped kit slots, never duplicates; conditioning uses existing skill levels',()=>{
  const kit=(key:string,slot:string)=>({m:{kit:key,slot}});
  assert.equal(kitBonuses([kit('blockguard','armour'),kit('blockguard','armour')]).defence,0);
  assert.equal(kitBonuses([kit('blockguard','armour'),kit('blockguard','accessory')]).defence,2);
  assert.equal(kitBonuses([kit('shiftline','utility'),kit('shiftline','accessory')]).pay,5);
  assert.equal(kitBonuses([kit('shiftline','utility'),kit('blockguard','accessory')]).pay,0);
  assert.equal(conditioningBonus(skillProgress('conditioning',90).level),1);
  assert.equal(conditioningBonus(skillProgress('conditioning',300).level),2);
  assert.equal(COURSES.length,12);
  assert.ok(COURSES.every(k=>skillProgress(k,0).level===1));
});
test('rent accrual caps at six periods, preserves fractional hour, cannot collect historical periods twice',()=>{
  const started=new Date(0),now=new Date(10.5*3600000);
  assert.equal(rentWindow(started,new Date(3599999),24).amount,0);
  assert.equal(rentWindow(started,new Date(3600000),24).amount,24);
  const rent=rentWindow(started,now,24);
  assert.equal(rent.amount,144);assert.equal(+rent.cursor,10*3600000);
  assert.equal(rentWindow(rent.cursor,now,24).amount,0);
  assert.equal(rentWindow(rent.cursor,new Date(11*3600000),24).amount,24);
});
test('court and hospital rules depend on case type and condition; district bail is rounded correctly',()=>{
  assert.deepEqual(['market','downtown','docks','industrial'].map(d=>districtBail(150,d)),[150,180,165,173]);
  assert.equal(needsHearing('theft',2,0),false);assert.equal(needsHearing('fight',1,0),true);
  assert.equal(needsHearing('bank_robbery',1,0),true);assert.equal(needsHearing('theft',3,1),true);
  assert.equal(conviction(64,65),false);assert.equal(conviction(65,65),true);
  assert.equal(injuryReason(90,true,20),'shot');assert.equal(injuryReason(19,false,20),'knockout');
  assert.equal(injuryReason(20,false,20),null);
  const reply=(action:string,data:any)=>toText({success:true,action,data},'$',fixture);
  assert.match(reply('hospital.status',{stay:{remainingSeconds:100,reason:'shot'}}),/\$treat 21/);
  assert.doesNotMatch(reply('hospital.status',{stay:{remainingSeconds:75,reason:'shot',treatment_used:true}}),/\$treat/);
  assert.match(reply('training.list',{here:false,cost:25,gain:15,courses:[skillProgress('creative',0)]}),/\$go 1/);
  assert.match(reply('estate.list',{rentPerHour:0,pending:0,cap:6,properties:[{...PROPERTIES[0],districtName:'Little Italy',owned:false}]}),/\$property buy 1/);
  assert.match(reply('police.court',{jail:{courtPhase:'pending',hearingSeconds:90}}),/Bail unavailable/);
});
