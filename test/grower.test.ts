import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../src/commands.ts';
import { skillProgress, growCapacity, growYield, tradeBonus } from '../src/skills.ts';
import { canUsePublicTransport, relayReply } from '../src/relay-policy.ts';
import { toText } from '../src/format.ts';
import { ITEMS, BUSINESSES } from '../src/content.ts';

test('grower command aliases parse bounded positive game quantities and plot IDs',()=>{
  for(const [text,action,params] of [
    ['?skills','skills.list',{}],['?grow','grow.list',{}],['?grow status','grow.list',{}],
    ['?plant 2','grow.plant',{quantity:2}],['?grow plant 1','grow.plant',{quantity:1}],
    ['?harvest 7','grow.harvest',{plot:7}],['?grow harvest 4','grow.harvest',{plot:4}],
    ['?grow abandon 9','grow.abandon',{plot:9}]
  ] as const){
    const result=parse(text);assert.equal(result.command.name,action);assert.deepEqual(result.params,params);
    assert.equal(canUsePublicTransport(text),false);
  }
  for(const cmd of ['?plant','?plant 0','?plant -1','?harvest 2.1','?grow abandon 0','?harvest 1 2'])assert.throws(()=>parse(cmd));
});
test('career progression is bounded and independent of character XP',()=>{
  assert.equal(skillProgress('growing',29).level,1);
  assert.deepEqual(skillProgress('growing',30),{key:'growing',name:'Growing',xp:30,level:2,nextAt:90});
  assert.equal(skillProgress('street_trade',300).nextAt,null);
  assert.deepEqual([1,2,3,4,5].map(growCapacity),[1,2,3,4,5]);
  assert.deepEqual([1,2,3,4,5].map(growYield),[2,2,3,3,4]);
  assert.deepEqual([1,2,3,4,5].map(tradeBonus),[0,5,10,15,20]);
  assert.ok(BUSINESSES.find(b=>b.key==='backroom')?.sells.includes('seeds'));
  const seed=ITEMS.find(i=>i.key==='seeds')!;assert.equal(seed.meta.growSeed,true);assert.equal(seed.meta.illegal,true);
  assert.equal('substance' in seed.meta,false);
});
test('grower replies are formatted and cannot escape into public relay chat',()=>{
  const reply=toText({success:true,action:'grow.harvest',data:{plot:4,item:'Kush',quantity:2,xp:15,skill:skillProgress('growing',30)}});
  assert.match(reply,/Harvested 2× Kush/);assert.match(reply,/Growing Lv 2/);
  for(const action of ['grow.list','grow.plant','grow.harvest','grow.abandon','skills.list']){
    const data={text:'SECRET plot #4',action,ok:true,private:false};
    assert.equal(relayReply(data,'City',false)?.private,true);
    assert.doesNotMatch(relayReply(data,'City',true)!.text,/SECRET/);
  }
});
