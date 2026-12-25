import {test} from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../src/commands.ts';
import { toText } from '../src/format.ts';
import { canUsePublicTransport, relayReply } from '../src/relay-policy.ts';
import { displayCommandText, renderCommandText } from '../src/command-text.ts';
import { standings, challenge, electedMayor, vote, THEMES, CHALLENGE_XP, rankTitle } from '../src/handlers/power.ts';
import { careerSkill, skillProgress } from '../src/skills.ts';
import {DEFAULTS} from '../src/config.ts';

test('all new actions and prefixes work; only explicit public board data may use public transport',()=>{
  for(const word of ['ranks','leaderboard','career','event','challenge','election','campaign','vote Alice']){
    const cmd=parse('?'+word).command;assert.match(cmd.name,/^power\./);
    assert.equal(canUsePublicTransport('?'+word),['ranks','leaderboard','election','campaign'].includes(word));
  }
  for(const action of ['power.vote','power.event','power.career','power.challenge']){
    assert.equal(relayReply({action,text:'SECRET',ok:true,private:true},'City',false)?.private,true);
    assert.doesNotMatch(relayReply({action,text:'SECRET',ok:true,private:true},'City',true)!.text,/SECRET/);
  }
  for(const prefix of ['!','!!','$','++','.']){
    const help=toText({success:true,action:'help.get',data:{}},prefix);
    assert.ok(help.includes(prefix+'ranks')&&help.includes(prefix+'hustle'));
    assert.doesNotMatch(help,/\?\w+|\[\[/);
    assert.equal(toText({success:false,action:null,error:{code:'INVALID_COMMAND',details:{}}},prefix),'❓ Unknown command. Try '+prefix+'help');
    assert.equal(renderCommandText('[[vote]] Alice',prefix),prefix+'vote Alice');
    assert.equal(displayCommandText('Try ?vote Alice. URL https://example.test/?help=1',prefix),'Try '+prefix+'vote Alice. URL https://example.test/?help=1');
  }
  assert.equal(careerSkill('politician'),'civic');assert.equal(careerSkill('entrepreneur'),'commerce');
  assert.equal(careerSkill('producer'),'creative');
  assert.equal(skillProgress('streetwise',30).level,2);
  assert.equal(rankTitle(20),'City Legend');
});
test('standings are city scoped, exclude NPCs and private values, and equal XP shares rank',async()=>{
  let calls=0;
  const db:any={query:async(sql:string,args:unknown[])=>{
    assert.match(sql,/c.world_id=\$1 AND c.city_id=\$2/);assert.match(sql,/NOT a.is_npc/);
    assert.deepEqual(args,['w','c',['excluded']]);calls++;
    return {rows:sql.includes('DISTINCT ON')?[{name:'Al',skill_key:'civic',xp:45}]:[
      {name:'Al',level:3,xp:250,job:'City Councillor',wallet:99999},{name:'Bo',level:3,xp:250,job:'Chef'},
      {name:'Cy',level:2,xp:110,job:null}]};
  }};
  const result=await standings({db},'w','c',['excluded']);
  assert.deepEqual(result.top.map(p=>[p.rank,p.title]),[[1,'City Boss'],[1,'City Boss'],[3,'Rising Star']]);
  assert.equal(result.leaders[0].skill.name,'Civic Leadership');
  assert.doesNotMatch(JSON.stringify(result),/99999|wallet/);assert.equal(calls,2);
});
test('challenge uses fixed reward and rejects repeat claim before awarding any XP',async()=>{
  const queries:string[]=[];
  const ctx:any={character:{id:'p',city_id:'c'},config:DEFAULTS,rng:()=>0,db:{query:async(sql:string)=>{
    queries.push(sql);
    if(sql.includes('SELECT id,theme'))return {rows:[{id:7,theme:THEMES[0].key,window_start:new Date(0)}]};
    if(sql.includes('INSERT INTO city_challenge_claims'))return {rowCount:0,rows:[]};
    throw new Error('reward logic reached after duplicate');
  }}};
  await assert.rejects(challenge(ctx),(e:any)=>e.code==='CHALLENGE_DONE');
  assert.equal(queries.length,2);assert.equal(CHALLENGE_XP,45);
  assert.ok(THEMES.length>=8);
});
test('election tie/no ballot returns vacant; self and repeated ballots cannot reach result',async()=>{
  assert.equal(electedMayor([]),null);
  assert.equal(electedMayor([{name:'A',votes:2},{name:'B',votes:2}]),null);
  assert.equal(electedMayor([{name:'A',votes:3},{name:'B',votes:1}]),'A');
  let candidate='p',calls=0;
  const ctx:any={character:{id:'p',city_id:'c',level:2},db:{query:async(sql:string)=>{
    calls++;
    if(sql.includes('SELECT n.character_id'))return{rows:[{character_id:candidate,name:'Al'}]};
    return{rowCount:0,rows:[]};
  }}};
  await assert.rejects(vote(ctx,{candidate:'Al'}),(e:any)=>e.code==='SELF_VOTE');assert.equal(calls,1);
  candidate='other';await assert.rejects(vote(ctx,{candidate:'Al'}),(e:any)=>e.code==='ALREADY_VOTED');assert.equal(calls,3);
});
