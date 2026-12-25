import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sentenceFor } from '../src/sentencing.ts';
import { DEFAULTS } from '../src/config.ts';
import { toText } from '../src/format.ts';
test('longer base and progressive recent repeat sentences with capped duration',()=>{
  assert.deepEqual(sentenceFor(1,0,0,DEFAULTS),{seconds:90,priorOffences:0,multiplier:1,bailCost:150});
  assert.equal(sentenceFor(1,0,1,DEFAULTS).seconds,135);
  assert.equal(sentenceFor(1,0,2,DEFAULTS).seconds,180);
  assert.equal(sentenceFor(1,0,3,DEFAULTS).seconds,225);
  assert.equal(sentenceFor(1,0,100,DEFAULTS).seconds,225);
  assert.equal(sentenceFor(5,10,100,DEFAULTS).seconds,1200);
  assert.equal(sentenceFor(1,0,1,{...DEFAULTS,jailSecondsPerStar:60}).seconds,90);
  assert.equal(sentenceFor(1,0,5,{...DEFAULTS,jailRepeatPercent:0}).seconds,90);
});
test('jail status and bail are concise, private-friendly and use a configured prefix',()=>{
  assert.match(toText({success:false,action:'city.travel',error:{code:'IN_JAIL',details:{remainingSeconds:90,bailCost:300}}},'!!'),/90s left · Bail 300\. !!bail/);
  assert.match(toText({success:true,action:'police.bail',data:{cost:0,expired:true}}),/No bail charged/);
});
