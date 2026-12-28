import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parse} from '../src/commands.ts';
import {relayReply,canUsePublicTransport} from '../src/relay-policy.ts';
import {toText} from '../src/format.ts';

test('market, gifts and player targeting use unambiguous short commands',()=>{
  assert.deepEqual(parse('?sell #3 420.22').params,{item:'3',price:420});
  assert.equal(parse('?sell "Leather Jacket" 420.99').command.name,'market.sell');
  assert.deepEqual(parse('?sell #3 420.22 3').params,{item:'3',price:420,quantity:3});
  assert.deepEqual(parse('?sell Leather Jacket 420.99').params,{item:'Leather Jacket',price:420});
  assert.deepEqual(parse('?market buy 33').params,{offer_id:33});
  assert.deepEqual(parse('?market take 3 420').params,{item:'3',max_price:420});
  assert.deepEqual(parse('?gift item @ricky #5').params,{target:'@ricky',item:'5'});
  assert.deepEqual(parse('?gift ricky 50.75').params,{target:'ricky',amount:50});
  assert.equal(parse('?rob Rick').command.name,'crime.mug');
  for(const input of ['?gig 101','?market buy 101','?sell 3 0.99','?sell 3 -1','?sell 3 NaN','?sell 3 1000000001'])assert.throws(()=>parse(input),undefined,input);
  assert.equal(parse('?pawn coffee').command.name,'shop.sell');
});
test('public market offers and private transfers have separate transport rules',()=>{
  assert.ok(canUsePublicTransport('?sell 3 420'));
  assert.ok(canUsePublicTransport('?market buy 4'));
  assert.ok(canUsePublicTransport('?market take 3'));
  assert.ok(!canUsePublicTransport('?transfer ricky 10'));
  assert.ok(!canUsePublicTransport('?gift item ricky 4'));
  const r={text:'Welcome',private:false,action:'player.join',ok:true,welcome:'private link code'};
  assert.match(relayReply(r,'City',false)?.welcome??'',/github\.com\/odsum\/dayzview\/releases/);
  assert.equal(relayReply(r,'City',true)?.welcome,undefined);
  assert.match(toText({success:true,action:'market.list',data:{here:true,listings:[{code:5,name:'Jacket',price:42,condition:80,seller:'Ricky',upgrade:'lining'}]}},'$'),/\$market buy 5/);
  assert.match(toText({success:true,action:'inventory.list',data:{items:[{name:'Jacket',code:3,quantity:1,saleCode:9,salePrice:420}]}}),/ON SALE #9 · 420/);
});
