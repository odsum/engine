import {test} from 'node:test';
import assert from 'node:assert/strict';
import {presentation} from '../src/presentation.ts';
test('stable district identity preserves renamed server display names',()=>{
  assert.deepEqual(presentation({success:true,action:'city.look',data:{districtSlug:'market',district:'Old Market'}}),{
    district:{slug:'market',name:'Old Market'},primary:{kind:'district',key:'market'}
  });
});
test('shop data carries live server prices and stable item and store keys',()=>{
  const visual=presentation({success:true,action:'shop.list',data:{goods:[{key:'coffee',name:'Coffee',shop:'Local Cafe',shopKey:'grocery',price:19,stock:3}]}});
  assert.deepEqual(visual?.goods,[{key:'coffee',name:'Coffee',shop:'Local Cafe',shopKey:'grocery',price:19,stock:3}]);
  assert.deepEqual(visual?.subjects,[{kind:'item',key:'coffee'}]);
});
test('successful item actions use the key and failed actions cannot change visuals',()=>{
  assert.deepEqual(presentation({success:true,action:'shop.buy',data:{key:'medkit',item:'Bandages'}}),{primary:{kind:'item',key:'medkit'}});
  assert.equal(presentation({success:false,action:'city.travel',error:{code:'UNKNOWN_PLACE',details:{}}}),undefined);
});
test('no private payload or arbitrary art URL is exported',()=>{
  assert.equal(presentation({success:true,action:'profile.get',data:{wallet:10000,privateToken:'hidden'}}),undefined);
  assert.equal(presentation({success:true,action:'item.use',data:{key:'https://example.com/a.png'}}),undefined);
});
