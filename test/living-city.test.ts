import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parse,COMMANDS} from '../src/commands.ts';
import {toText} from '../src/format.ts';
import {canUsePublicTransport,relayReply} from '../src/relay-policy.ts';
import {careerBonus,careerSkill,skillProgress} from '../src/skills.ts';
import {npcLoot,robberyChance,simulateCity,cashRisk,playerTargetChance,weightedTarget} from '../src/npc.ts';
import {DEFAULTS} from '../src/config.ts';
import {JOBS,MISSIONS} from '../src/content.ts';

test('short commands, guide and private-result routing remain consistent',()=>{
  for(const [cmd,action] of [['?gig 5','hustle.quick'],['?hustle run 5','hustle.quick'],['?talk Mama Rosalia','npc.talk'],['?news','city.news'],['?patrol 4','police.patrol'],['?grow start 1','grow.start'],['?help full','help.full']]){
    assert.equal(parse(cmd).command.name,action);
  }
  assert.throws(()=>parse('?gig 0'));assert.throws(()=>parse('?patrol nope'));
  for(const cmd of ['?gig 5','?talk Mama Rosalia'])assert.equal(canUsePublicTransport(cmd),true);
  for(const cmd of ['?patrol 4','?grow start 1'])assert.equal(canUsePublicTransport(cmd),false);
  assert.equal(canUsePublicTransport('?news'),true);
  for(const action of ['police.patrol','grow.start']){
    const reply={action,text:'PRIVATE DETAILS',ok:true,private:true};
    assert.equal(relayReply(reply,'City',false)?.private,true);
    assert.doesNotMatch(relayReply(reply,'City',true)!.text,/PRIVATE DETAILS/);
  }
  assert.match(toText({success:true,action:'help.get',data:{}}),/\?gig/);
  assert.ok(COMMANDS.some(c=>c.name==='help.full'));
});

test('career skills have usable progression and bounded wage bonuses',()=>{
  assert.equal(careerSkill('designer'),'creative');assert.equal(careerSkill('dj'),'creative');
  assert.equal(careerSkill('chef'),'hospitality');assert.equal(careerSkill('medic'),'healthcare');
  assert.equal(skillProgress('creative',36).level,2);
  assert.equal(careerBonus(2),5);assert.equal(careerBonus(100),20);
  assert.ok(JOBS.filter(j=>j.level===1).length>=6);
  assert.ok(MISSIONS.filter(m=>m.item===null).length>=5);
  const msg=toText({success:true,action:'hustle.quick',data:{code:3,reward:90,cost:30,net:60,xp:20,skill:skillProgress('logistics',12)}});
  assert.match(msg,/\+60 net/);assert.match(msg,/30 supply cost/);
});

test('NPC loss never touches bank, is small and bounded by cash; safer districts reduce risk',()=>{
  assert.equal(npcLoot(200,20,10),20);assert.equal(npcLoot(45,20,10),4);assert.equal(npcLoot(0,20,10),0);
  assert.equal(npcLoot(10,100,150),10);assert.equal(npcLoot(100,20,-5),0);
  assert.ok(robberyChance(80)<robberyChance(20));
});

test('NPC tick is disabled at room registration and scopes eligible cities at the database boundary',async()=>{
  let calls:any[]=[];
  const w:any={db:{query:async(sql:string,args:unknown[])=>{calls.push({sql,args});return{rows:[]};}},config:DEFAULTS,rng:()=>0,requestId:null};
  await simulateCity(w,'world',{simulateNpc:false});assert.equal(calls.length,0);
  await simulateCity(w,'world',{activeCityIds:[],activeAccountIds:[]});
  assert.equal(calls.length,1);assert.match(calls[0].sql,/npc_next_at/);assert.deepEqual(calls[0].args,['world',[]]);
});

test('NPC patrol raises suspicion with integer parameters when a case needs further investigation',async()=>{
  const calls:any[]=[];
  const w:any={
    config:{...DEFAULTS,npcCrimeChance:0,npcArrestChance:1,arrestSuspicion:65},
    rng:()=>0.5,requestId:null,
    db:{query:async(sql:string,args:unknown[])=>{
      calls.push({sql,args});
      let rows:any[]=[];
      if(sql.includes('SELECT id FROM cities'))rows=[{id:'city'}];
      else if(sql.includes('SELECT o.id,c.id AS character_id'))rows=[{id:'officer',character_id:'cop',name:'Officer',district_id:'district'}];
      else if(sql.includes('LEFT JOIN LATERAL'))rows=[{id:'suspect',district_id:'district',case_id:'case',wanted:1,suspicion_score:20,is_npc:true}];
      return {rows};
    }}
  };
  await simulateCity(w,'world');
  const update=calls.find(x=>x.sql.includes('UPDATE police_case_suspects'));
  assert.ok(update);
  const local=calls.find(x=>x.sql.includes('LEFT JOIN LATERAL'));
  assert.match(local.sql,/c.district_id=ANY\(\$4::uuid\[\]\)/);
  assert.deepEqual(local.args[3],['district']);
  assert.match(update.sql,/suspicion_score=\$3::integer/);
  assert.match(update.sql,/CASE WHEN \$3::integer >= \$4::integer/);
  assert.deepEqual(update.args,['case','suspect',45,65]);
});

test('more carried money increases target risk but keeps the player-target switch and risk cap',()=>{
  assert.equal(cashRisk(0),1); assert.equal(cashRisk(250),2); assert.equal(cashRisk(500),3); assert.equal(cashRisk(500000),3);
  assert.equal(playerTargetChance(0,3),0);assert.equal(playerTargetChance(1,3),1);
  assert.ok(playerTargetChance(.35,3)>playerTargetChance(.35,1));
  assert.equal(weightedTarget(()=>.4,[0,500],cashRisk),500);
  assert.equal(weightedTarget(()=>.1,[0,500],cashRisk),0);
});

test('stable numeric shortcuts and NPC ambitions',async()=>{
  assert.equal(parse('?go 2').params.district,'2');
  assert.deepEqual(parse('?buy 1 3').params,{item:'1',quantity:3});
  assert.equal(parse('?gig 33').params.mission_id,33);
  assert.equal(parse({action:'item.use',parameters:{item:4}}).params.item,'4');
  assert.equal(parse('?go 999').params.district,'999'); // catalogue validation happens in the transaction
  assert.throws(()=>parse('?go 0'));
  const {npcGoal}=await import('../src/npc.ts');
  assert.equal(npcGoal('criminal',2,500,false,500),'build');
  assert.equal(npcGoal('criminal',3,500,false,500),'found');
  assert.equal(npcGoal('criminal',3,500,true,500),'recruit');
  assert.equal(npcGoal('worker',2,50,false,500),'career');
});

test('police case expiration preserves records and uses configured pursuit windows',async()=>{
  const {expirePoliceCases}=await import('../src/police-cases.ts');
  const calls:any[]=[];
  await expirePoliceCases({config:DEFAULTS,db:{query:async(sql:string,args:unknown[])=>{calls.push({sql,args});return {rows:[]}}}} as any,'world');
  assert.equal(calls.length,1);
  assert.match(calls[0].sql,/UPDATE police_cases pc SET status='closed'/);
  assert.match(calls[0].sql,/bank_robbery/);
  assert.deepEqual(calls[0].args,['world',300,900,900,1800]);
});
test('business protection retaliation is bounded per feud',async()=>{
  const {feudLimit}=await import('../src/npc-protection.ts');
  assert.equal(feudLimit(1),2);
  assert.equal(feudLimit(2),3);
  assert.equal(feudLimit(20),3);
});

test('street decisions respect friendship, proximity, security and gear',async()=>{
  const {targetWeight,encounterChance}=await import('../src/npc.ts');
  assert.equal(targetWeight(25,true,0),0);
  assert.ok(targetWeight(-20,true,50)>targetWeight(0,true,50));
  assert.ok(targetWeight(0,true,50)>targetWeight(0,false,50));
  assert.ok(targetWeight(0,true,20)>targetWeight(0,true,80));
  assert.ok(encounterChance(50,6,0)>encounterChance(50,0,0));
  assert.ok(encounterChance(50,6,4)<encounterChance(50,6,0));
  assert.equal(encounterChance(0,99,0),.85);
  assert.equal(encounterChance(100,0,99),.05);
});
