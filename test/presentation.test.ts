import {test} from 'node:test';
import assert from 'node:assert/strict';
import {presentation as render} from '../src/presentation.ts';
import * as fixture from '../src/content.ts';
const presentation=(r:Parameters<typeof render>[0])=>render(r,fixture);
test('stable district identity preserves renamed server display names',()=>{
  assert.deepEqual(presentation({success:true,action:'city.look',data:{districtSlug:'market',district:'Old Market'}}),{
    district:{slug:'market',name:'Old Market'},primary:{kind:'district',key:'market'},people:[]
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
test('local roster and gig board expose only display-safe fields',()=>{
  const roster=presentation({success:true,action:'city.look',data:{districtSlug:'market',district:'Little Italy',people:[{name:'Player',is_npc:false,title:'Courier',account_id:'hidden'}]}});
  assert.deepEqual(roster?.people,[{name:'Player',npc:false,job:'Courier'}]);
  const board=presentation({success:true,action:'hustle.list',data:{districtSlug:'market',district:'Little Italy',missions:[{code:3,title:'Supply run',boss:'Mama Rosalia',reward:20,xp:10,status:'accepted',here:false,bossSlug:'market',dropSlug:'docks',item:'Coffee',quantity:1,assigned_character_id:'hidden'}],nearby:[{name:'Downtown',slug:'downtown',count:2,code:66}]}});
  assert.equal(board?.missions?.[0].dropSlug,'docks');
  assert.equal(board?.missions?.[0].code,3);
  assert.deepEqual(board?.nearbyGigs,[{name:'Downtown',slug:'downtown',count:2}]);
  assert.doesNotMatch(JSON.stringify(board),/hidden|assigned_character_id/);
});
test('assigned missions advertise their delivery district instead of the original contact',async()=>{
  const {toText}=await import('../src/format.ts');
  const mission={code:3,title:'Supply run',boss:'Mama Rosalia',reward:20,xp:10,status:'accepted',here:true,bossSlug:'market',dropSlug:'docks',dropAt:'The Docks',item:'Coffee',quantity:1};
  const result=(districtSlug:string)=>toText({success:true,action:'hustle.list',data:{districtSlug,district:districtSlug,missions:[mission],nearby:[]}},'!!');
  assert.match(result('market'),/!!go docks/);assert.doesNotMatch(result('market'),/!!gig 3/);
  assert.match(result('docks'),/!!deliver 3/);
});
