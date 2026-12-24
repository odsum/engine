// HTTP contract test with a small DB stub; real database behavior is covered by server.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type pg from 'pg';
import { createApp } from '../src/server.ts';

test('room relay requires a scoped key, holds a single lease and validates requests', async () => {
  const queries: string[] = [];
  const query = async (sql: string) => {
    queries.push(sql);
    if (sql.includes('JOIN cities')) return { rows: [{ city_id:'city', name:'alpha' }] };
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
    assert.deepEqual(await call('alpha','start',key,'one'),{status:200,body:{cursor:42,city:'alpha'}});
    assert.equal((await call('alpha','start',key,'two')).status,409);
    assert.equal((await call('alpha','command',key,'one',{username:'guest',text:'?join Guest',messageId:'1'})).status,400);
    assert.equal((await call('alpha','command',key,'one',{username:'sam',text:'hello',messageId:'2'})).status,400);
    assert.equal((await call('alpha','events',key,'one',{online:[],after:-1})).status,400);
    assert.equal((await call('alpha','stop',key,'one')).status,200);
    assert.equal((await call('alpha','start',key,'two')).status,200);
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
});
