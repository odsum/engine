// HTTP contract test with a small DB stub; real database behavior is covered by server.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type pg from 'pg';
import { createApp } from '../src/server.ts';

test('room relay requires a scoped key, holds a single lease and validates requests', async () => {
  const queries: string[] = [];
  const query = async (sql: string,args:unknown[]=[]) => {
    queries.push(sql);
    if (sql.includes('SELECT username FROM player_tokens')) return { rows: [{username:'host1'}] };
    if (sql.includes('JOIN cities')) return { rows: [{ city_id:'city', name:'alpha' }] };
    if(sql.includes('SELECT 1 FROM characters'))return {rows:args[1]==='new_player'?[]:[{one:1}]};
    if (sql.includes('max(id)')) return { rows: [{ n:'42' }] };
    throw new Error('unexpected query');
  };
  const key='a'.repeat(32);
  const {server} = createApp({query} as unknown as pg.Pool, {alpha:key});
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+(server.address() as AddressInfo).port;
  async function call(room:string, action:string, token:string, instance:string, payload:object={}) {
    const response=await fetch(`${base}/v1/rooms/${room}/bot/${action}`,{
      method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},
      body:JSON.stringify({instance,...payload})
    });
    return {status:response.status,body:await response.json()};
  }
  try {
    assert.equal((await call('alpha','start','wrong','one')).status,401);
    assert.equal((await call('bravo','start',key,'one')).status,401);
    assert.equal(queries.length,0);
    assert.equal((await call('alpha','events',key,'one')).status,409);
    assert.deepEqual(await call('alpha','start',key,'one',{operator:'host1'}),{status:200,body:{cursor:42,city:'alpha'}});
    assert.equal((await call('alpha','start',key,'two',{operator:'host2'})).status,409);
    assert.equal((await call('alpha','command',key,'one',{username:'host1',text:'?help',messageId:'host'})).status,409);
    assert.equal((await fetch(base+'/v1/rooms/alpha/events',{headers:{authorization:'Bearer user-token'}})).status,409);
    assert.equal((await call('alpha','command',key,'one',{username:'guest',text:'?join Guest',messageId:'1'})).status,400);
    assert.equal((await call('alpha','command',key,'one',{username:'sam',text:'hello',messageId:'2'})).status,400);
    assert.equal((await call('alpha','events',key,'one',{online:[],after:-1})).status,400);
    const help=await call('alpha','command',key,'one',{username:'new_player',text:'?help',messageId:'3'});
    assert.equal(help.status,200);
    assert.equal(help.body.reply.private,true);
    assert.match(help.body.reply.text,/\?join or \?hustle/);
    assert.equal(help.body.reply.ok,false);
    for(const [idx,text] of ['?bank','?bag','?deposit 50'].entries()){
      const blocked=await call('alpha','command',key,'one',{username:'public_player'+idx,text,messageId:'blocked'+idx,publicOnly:true});
      assert.equal(blocked.status,400);assert.equal(blocked.body.error,'private replies unavailable');
    }
    const typo=await call('alpha','command',key,'one',{username:'returning_player',text:'?gigg 33',messageId:'typo'});
    assert.equal(typo.status,200);
    assert.equal(typo.body.reply.private,true);
    assert.match(typo.body.reply.text,/\?gig <mission_id>/);
    const usage=await call('alpha','command',key,'one',{username:'returning_player2',text:'?buy',messageId:'usage',publicOnly:true});
    assert.equal(usage.status,200);
    assert.equal(usage.body.reply.private,false);
    assert.match(usage.body.reply.text,/\?buy <item> \[quantity\]/);
    assert.ok(!queries.some(q=>q.includes('INSERT INTO player_tokens')));

    assert.equal((await call('alpha','stop',key,'one')).status,200);
    const stopped=await fetch(base+'/v1/rooms/alpha/events',{headers:{authorization:'Bearer user-token'}});
    assert.equal((await stopped.json()).error,'not in this room');
    assert.equal((await call('alpha','start',key,'two',{operator:'host2'})).status,200);
  } finally { server.closeAllConnections(); await new Promise<void>(r=>server.close(()=>r())); }
});

import { botFeed } from '../src/events.ts';
test('bot feed returns public city news once and filters private recipients', async () => {
  const query = async (sql:string) => {
    if(sql.startsWith('SELECT * FROM game_events'))return {rows:[
      {id:1,visibility:'public',event_type:'job.hired',payload:{text:'News'}},
      {id:2,visibility:'character_private',event_type:'crime.mugged',actor_character_id:'alice',payload:{text:'Private'}},
      {id:3,visibility:'admin_private',event_type:'admin.audit',payload:{text:'Hidden'}},
    ]};
    if(sql.includes('SELECT p.provider_user_id'))return {rows:[{u:'alice'},{u:'offline'}]};
    return {rows:[]};
  };
  const pool={connect:async()=>({query,release(){}})} as unknown as pg.Pool;
  assert.deepEqual(await botFeed(pool,'world','city','stumblechat',0,['alice']), {
    events:[
      {id:1,type:'job.hired',text:'News',room:true,to:[]},
      {id:2,type:'crime.mugged',text:'Private',room:false,to:['alice']},
    ],cursor:3,
  });
  const newsOnly=await botFeed(pool,'world','city','stumblechat',0,['alice'],{publicOnly:true,news:true});
  assert.equal(newsOnly.events.length,1);assert.equal(newsOnly.events[0].room,true);
  assert.deepEqual(await botFeed(pool,'world','city','stumblechat',0,['alice'],{publicOnly:true,news:false}),{events:[],cursor:3});
});

test('dashboard is room-key scoped and returns only public city roster, NPCs and aggregate statistics', async()=>{
  const key='d'.repeat(32),queries:string[]=[];
  const query=async(sql:string)=>{
    queries.push(sql);
    if(sql.startsWith('SELECT r.city_id'))return {rows:[{city_id:'city',name:'alpha'}]};
    if(sql.includes('max(id)'))return {rows:[{n:5}]};
    if(sql.startsWith('SELECT COALESCE(c.display_alias,c.name) AS name,c.status'))return {rows:[{name:'Alpha',status:'active',world_status:'active',secret:'hidden'}]};
    if(sql.includes('SELECT COALESCE(c.session_nick,c.name) AS name,c.npc_role,a.is_npc'))return {rows:[
      {name:'Player One',username:'player1',district_slug:'market',is_npc:false,balance:98765,health:7},
      {name:'Host Avatar',username:'host1',district_slug:'market',is_npc:false},
      {name:'Shopkeeper',district_slug:'market',district:'Market',is_npc:true,npc_status:'active',npc_job:'Merchant',wallet:77777}
    ]};
    if(sql.startsWith('SELECT slug,name'))return {rows:[{slug:'market',name:'Market',security_rating:50,economic_rating:80}]};
    if(sql.includes('count(*) FROM businesses'))return {rows:[{businesses:2,missions_available:3,missions_active:1,public_events:4}]};
    if(sql.includes('SELECT COALESCE(c.session_nick,c.name) AS name,c.level,c.experience'))return {rows:[{name:'Player One',level:2,xp:125,job:'City Councillor',wallet:98765}]};
    if(sql.includes('SELECT DISTINCT ON (s.skill_key)'))return {rows:[{name:'Player One',skill_key:'civic',xp:40}]};
    if(sql.includes('FROM city_election_candidates'))return {rows:[]};
    if(sql.includes('event_type AS type')){
      assert.match(sql,/visibility='public'/);
      return {rows:[{type:'news',text:'Market opened',at:'2026-12-24T10:00:00Z',privateField:'do not return'}]};
    }
    if(['BEGIN','COMMIT','ROLLBACK'].includes(sql))return {rows:[]};
    throw new Error('unexpected query '+sql);
  };
  const {server}=createApp({query,connect:async()=>({query,release(){}})} as unknown as pg.Pool,{alpha:key});
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+(server.address() as AddressInfo).port+'/v1/rooms/';
  const get=(room:string,token:string)=>fetch(base+room+'/bot/dashboard',{headers:{authorization:'Bearer '+token}});
  const post=(room:string,token:string)=>fetch(base+room+'/bot/dashboard',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:'{}'});
  try{
    assert.equal((await get('alpha','wrong')).status,401);
    assert.equal((await get('beta',key)).status,401);
    assert.equal((await post('alpha','wrong')).status,401);
    assert.equal((await post('beta',key)).status,401);
    assert.equal(queries.length,0);
    const inactive=await (await get('alpha',key)).json();
    assert.equal(inactive.relay.active,false);
    assert.equal(inactive.stats.players,2);
    const inactivePost=await post('alpha',key);
    assert.equal(inactivePost.status,200);
    assert.equal((await inactivePost.json()).relay.active,false);
    const start=await fetch(base+'alpha/bot/start',{method:'POST',headers:{authorization:'Bearer '+key},body:JSON.stringify({instance:'one',operator:'host1'})});
    assert.equal(start.status,200);
    const res=await post('alpha',key);assert.equal(res.status,200);
    const dashboard=await res.json();
    const liveDashboard=async(instance:string,token=key)=>fetch(base+'alpha/bot/events',{method:'POST',headers:{authorization:'Bearer '+token},body:JSON.stringify({instance,dashboardOnly:true})});
    assert.equal((await liveDashboard('one','wrong')).status,401);
    assert.equal((await liveDashboard('different')).status,409);
    await new Promise(r=>setTimeout(r,10));
    const throughRelay=await liveDashboard('one');
    assert.equal(throughRelay.status,200);
    const viaRelay=await throughRelay.json();
    assert.equal(viaRelay.relay.lastSeenAt,dashboard.relay.lastSeenAt); // view does not renew the lease
    assert.deepEqual(viaRelay.stats,dashboard.stats);
    assert.equal(viaRelay.events,undefined);
    assert.equal(dashboard.relay.operator,'host1');
    assert.deepEqual(dashboard.power.top,[{name:'Player One',level:2,xp:125,job:'City Councillor',rank:1,title:'City Boss'}]);
    assert.equal(dashboard.power.leaders[0].skill.key,'civic');
    assert.deepEqual(dashboard.players,[{name:'Player One',active:false}]);
    assert.deepEqual(dashboard.npcs,[{name:'Shopkeeper',district:'Market',role:'Merchant',status:'active',level:null,crew:null,goal:'Build career experience',properties:0,equipped:0,activity:null}]);
    assert.deepEqual(dashboard.stats,{players:1,activePlayers:0,npcs:1,businesses:2,availableMissions:3,activeMissions:1,publicEventsLastHour:4});
    assert.equal(dashboard.districts[0].players,1);
    assert.equal(dashboard.districts[0].npcs,1);
    assert.deepEqual(dashboard.publicNews,[{type:'news',text:'Market opened',at:'2026-12-24T10:00:00Z'}]);
    assert.doesNotMatch(JSON.stringify(dashboard),/98765|77777|privateField|Host Avatar|player1|secret/);
    assert.ok(!queries.some(q=>/INSERT|UPDATE|DELETE/.test(q)));
  }finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
});

test('normalized room keys can authenticate without DB access, and remain scoped',async()=>{
  const key='test-'.repeat(10);
  const {server}=createApp({query:async()=>{throw new Error('must not query DB');}} as unknown as pg.Pool,{' https://stumblechat.com/room/Alpha ': ' '+key+' '});
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+(server.address() as AddressInfo).port;
  const call=(room:string,token:string)=>fetch(base+'/v1/rooms/'+room+'/bot/authenticate',{method:'POST',headers:{authorization:'Bearer '+token},body:'{}'});
  try{
    const accepted=await call('alpha',key);
    assert.equal(accepted.status,200);
    assert.deepEqual(await accepted.json(),{authenticated:true,room:'alpha'});
    assert.equal((await call('alpha',key.toUpperCase())).status,401);
    assert.equal((await call('beta',key)).status,401);
  }finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
});

test('home alerts are explicitly opt-in, recipient-scoped and independent of public news',async()=>{
  const events=[
    {id:1,visibility:'public',event_type:'job.hired',payload:{text:'Public'}},
    {id:2,visibility:'character_private',event_type:'home.raid.alert',actor_character_id:'owner',payload:{text:'Home alert'}},
    {id:3,visibility:'character_private',event_type:'estate.security',actor_character_id:'owner',payload:{text:'Alarm paid'}},
    {id:4,visibility:'character_private',event_type:'home.raid.alert',actor_character_id:'offline',payload:{text:'Other home'}}
  ];
  const query=async(sql:string,args:any[])=>sql.startsWith('SELECT * FROM game_events')?{rows:events}:
    sql.includes('SELECT p.provider_user_id')?{rows:[{u:args[1]}]}:{rows:[]};
  const pool={connect:async()=>({query,release(){}})} as unknown as pg.Pool;
  assert.deepEqual(await botFeed(pool,'world','city','stumblechat',0,['owner'],{publicOnly:true,news:false,homeAlerts:true}),{
    events:[{id:2,type:'home.raid.alert',text:'Home alert',room:false,to:['owner']}],cursor:4
  });
  assert.deepEqual(await botFeed(pool,'world','city','stumblechat',0,['owner'],{publicOnly:true,news:false}),{events:[],cursor:4});
});
