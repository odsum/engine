import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canUsePublicTransport,relayReply,publicEventText} from '../src/relay-policy.ts';

test('room-safe actions work without PMs; private reads and mutations are blocked without PMs',()=>{
  for(const text of ['?hustle','?join Alice','?go docks','?map','?look','?shop','?jobs','?apply courier','?accept 42','?quit','?prices','?buy coffee','?work','?hustle list','?gig 33','?mug Bob','?heist go'])
    assert.equal(canUsePublicTransport(text),true,text);
  for(const text of ['?me','?bank','?bank deposit 50','?withdraw 20','?bag','?bags','?inv','?stash put coffee','?help full','?crew info','?cases','?unknown'])
    assert.equal(canUsePublicTransport(text),false,text);
});
test('only explicitly public action results may go to a room; private data and unknown actions fail closed',()=>{
  for(const action of ['bank.balance','bank.deposit','bank.withdraw','inventory.list','gear.list','profile.get','crew.info','item.use','other.future']){
    const original={text:'SECRET WALLET INVENTORY',action,ok:true,private:false};
    const privateResult=relayReply(original,'Port Vale',false)!;
    assert.equal(privateResult.private,true,action);
    const publicOnly=relayReply(original,'Port Vale',true)!;
    assert.doesNotMatch(publicOnly.text,/SECRET/,action);
  }
  const welcome=relayReply({action:'player.join',text:'Welcome! Wallet 200',private:false,ok:true},'Port Vale',true)!;
  assert.equal(welcome.private,false);assert.match(welcome.text,/Port Vale/);assert.doesNotMatch(welcome.text,/Wallet|200/);
  assert.deepEqual(relayReply({action:'city.look',text:'Market',private:false,ok:true},'Port Vale',true),{action:'city.look',text:'Market',private:false,ok:true});
  assert.equal(relayReply({action:'city.travel',text:'You are jailed',private:false,ok:false},'Port Vale',false)!.private,false);
  assert.doesNotMatch(relayReply({action:'city.travel',text:'You are jailed',private:false,ok:false},'Port Vale',true)!.text,/jailed/);
});
test('previously public arrest notices do not reveal the private fine or seized bag contents',()=>{
  assert.equal(publicEventText('police.arrest.completed','Alice was arrested: 30s in jail, fined 200, lost coffee'),'Alice was arrested: 30s in jail');
  assert.equal(publicEventText('job.hired','Alice was hired'),'Alice was hired');
});

test('public command completions stay public while the personal payload is omitted',()=>{
  for(const action of ['crime.mug','crime.fight','heist.go','hustle.quick','job.work','city.news']) {
    const result=relayReply({action,text:'Game action completed',ok:true,private:true},'City',false)!;
    assert.equal(result.private,false,action);
  }
  const board=relayReply({action:'hustle.list',text:'Gigs\n#1 Public gig\n#2 Secret delivery · ⏳ yours',ok:true,private:true},'City',false)!;
  assert.equal(board.private,false);assert.doesNotMatch(board.text,/Secret/);
  assert.match(relayReply({action:'player.join',text:'Use ?join <gamename>',ok:false,private:false},'City',true)!.text,/join/);
});
