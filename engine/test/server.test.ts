import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID as uuid } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { migrate } from '../src/migrate.ts';
import { createApp } from '../src/server.ts';

const name = `server_test_${process.pid}`;
const admin = new pg.Pool({ database: 'postgres' });
let pool: pg.Pool, base: string, app: ReturnType<typeof createApp>;

before(async () => {
  await admin.query(`CREATE DATABASE ${name}`);
  pool = new pg.Pool({ database: name });
  await migrate(pool);
  app = createApp(pool, { botville: 'b'.repeat(32) });
  await new Promise<void>((r) => app.server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});
after(async () => { try { if(app){app.server.close(); app.server.closeAllConnections();} if(pool){await pool.end();await admin.query(`DROP DATABASE ${name}`);} } finally {await admin.end();} });

const call = async (path: string, token: string, payload?: object) => {
  const r = await fetch(base + path, { method: payload ? 'POST' : 'GET', headers: { authorization: `Bearer ${token}` },
    body: payload && JSON.stringify(payload) });
  return { status: r.status, body: await r.json() as any };
};
const claim = async (username: string) => (await call('/v1/players', '', { username })).body.token as string;
const enter = (room: string, t: string, city?: string) => call(`/v1/rooms/${room}/enter`, t, city ? { city } : {});
const say = async (room: string, t: string, text: string) =>
  (await call(`/v1/rooms/${room}/commands`, t, { text, nickname:/^\?join (.+)$/.exec(text)?.[1], messageId: uuid() })).body.reply?.text as string;
const news = async (room: string, t: string, after: number) => (await call(`/v1/rooms/${room}/events?after=${after}`, t)).body;

test('a room registers once, a player is the same in every city and plays one room at a time', async () => {
  const sam = await claim('Sam'), kim = await claim('kim');
  assert.equal((await call('/v1/players', '', { username: 'SAM' })).status, 409);
  assert.equal((await enter('alpha', 'wrong')).status, 401);

  const first = (await enter('Alpha', sam)).body;
  assert.deepEqual([first.city, first.registered, first.joined], ['alpha', true, false]);
  assert.equal((await enter('alpha', kim, 'Other Name')).body.registered, false);
  assert.match(await say('alpha', sam, '?join Sam'), /Welcome to alpha, Sam/);
  assert.match(await say('alpha', kim, '?join Kim'), /Welcome to alpha, Kim/);
  await say('alpha', sam, '?deposit 50');

  const second = await enter('bravo', sam);
  assert.deepEqual([second.status, second.body.room], [409, 'alpha']);
  assert.equal((await call('/v1/rooms/bravo/commands', sam, { text: '?me', messageId: uuid() })).status, 409);

  await call('/v1/rooms/alpha/leave', sam, {});
  const bravo = (await enter('bravo', sam, 'Bravo Bay')).body;
  assert.deepEqual([bravo.city, bravo.registered, bravo.joined], ['Bravo Bay', true, true]);
  assert.match(await say('bravo', sam, '?me'), /Wallet 150 · 🏦 Bank 50/);
  assert.match(await say('bravo', sam, '?map'), /Bravo Bay/);
  assert.doesNotMatch(await say('bravo', sam, '?look'), /Kim/);
  // Every city has its own job board and it works.
  const job = /#(\d+) ☕/.exec(await say('bravo', sam, '?hustle'))![1];
  assert.match(await say('bravo', sam, `?accept ${job}`), /accepted/);

  // City news stays in its city.
  await say('bravo', sam, '?apply courier');
  assert.ok((await news('bravo', sam, bravo.cursor)).events.some((e: any) => /Sam was hired/.test(e.text)));
  assert.ok(!(await news('alpha', kim, first.cursor)).events.some((e: any) => /hired/.test(e.text)));
  await app.beat();
});

test('bot-only players join the shared world, reserve their account and receive scoped news', async () => {
  const token='b'.repeat(32), instance='integration-bot';
  const bot=(action:string, payload:object={})=>call('/v1/rooms/botville/bot/'+action,token,{instance,...payload});
  const host=await claim('operator_account');
  await enter('botville',host);await say('botville',host,'?join Operator');
  const start=await bot('start',{operator:'operator_account'});
  assert.equal(start.status,200);
  assert.equal((await enter('botville',host)).status,409);
  assert.equal((await bot('command',{username:'operator_account',text:'?me',messageId:uuid()})).status,409);
  const prompt=await bot('command',{username:'bot_alice',text:'?look',messageId:uuid()});
  assert.equal(prompt.body.reply.ok,false);assert.match(prompt.body.reply.text,/\?join or \?hustle/);
  // Explicitly name the character immediately after the prompt.
  const joined=await bot('command',{username:'bot_alice',text:'?hustle',nickname:'Bot Alice',messageId:uuid()});
  assert.equal(joined.body.reply.ok,true);
  assert.match(joined.body.reply.text,/Gigs/);assert.match(joined.body.reply.welcome,/Welcome to botville/);
  const code=/link code \(30 min\): ([a-f0-9]{32})/.exec(joined.body.reply.welcome)?.[1];assert.ok(code);
  assert.equal(joined.body.reply.private,false);
  assert.doesNotMatch(joined.body.reply.text,/You have|Wallet|Bank/);
  assert.equal((await call('/v1/players','',{username:'bot_alice'})).status,409);
  const linked=await call('/v1/players','',{username:'bot_alice',claimCode:code});assert.equal(linked.status,200);assert.ok(linked.body.token);
  assert.equal((await call('/v1/players','',{username:'bot_alice',claimCode:code})).status,409);
  const bob=await bot('command',{username:'bot_bob',text:'?join',nickname:'Bot Bob',messageId:uuid()});
  assert.equal(bob.body.reply.ok,true);
  await pool.query(`INSERT INTO game_events(world_id,city_id,actor_character_id,event_type,visibility,payload)
    SELECT c.world_id,c.city_id,c.id,'test.private','character_private','{"text":"Private to Alice"}'::jsonb
    FROM characters c JOIN platform_identities p ON p.account_id=c.account_id
    WHERE p.provider='stumblechat' AND p.provider_user_id='bot_alice'`);
  const result=await bot('events',{after:start.body.cursor,online:['bot_alice','bot_bob']});
  assert.ok(result.body.events.some((e:any)=>e.room && /Bot Alice rolled/.test(e.text)));
  assert.ok(!result.body.events.some((e:any)=>e.type==='test.private'));
  const quiet=await bot('events',{after:start.body.cursor,online:[],news:false});
  assert.equal(quiet.body.events.length,0);assert.ok(quiet.body.cursor>=result.body.cursor);
  const dashboard=await call('/v1/rooms/botville/bot/dashboard',token);
  assert.equal(dashboard.status,200);assert.equal(dashboard.body.relay.operator,'operator_account');
  assert.ok(dashboard.body.players.some((p:any)=>p.name==='Bot Alice'));
  assert.ok(!dashboard.body.players.some((p:any)=>p.name==='Operator'));
  assert.ok(!JSON.stringify(dashboard.body).includes('Private to Alice'));
  assert.equal((await bot('stop')).status,200);
  assert.equal((await enter('botville',host)).body.joined,true);
  assert.match(await say('botville',host,'?me'),/Operator/);
});

// Optional cross-repository acceptance test: real Chromium DOM + real DAYZVIEW
// background transport + real HTTP engine + PostgreSQL. Only Chrome's host APIs
// are simulated; the native chat site is not contacted.
test('browser panel end-to-end: live district, roster, local gigs, work, bank, jail and responsive tabs',
  {skip:!process.env.DAYZVIEW_TEST_CHROMIUM||!process.env.DAYZVIEW_SOURCE,timeout:90000},async()=>{
  const {createRequire}=await import('node:module');
  const {readFileSync,existsSync}=await import('node:fs');
  const {resolve,extname}=await import('node:path');
  const {createContext,runInContext}=await import('node:vm');
  const require=createRequire(import.meta.url);
  const {chromium}=require('playwright');
  const root=resolve(process.env.DAYZVIEW_SOURCE!);
  const token=await claim('panelhero');
  const room='panelcity';
  await enter(room,token);
  await say(room,token,'?join PanelHero');
  await pool.query("UPDATE worlds SET config=config||'{}'::jsonb||'{\"rateLimitMax\":1000,\"travelCooldownSeconds\":0,\"gigCooldownSeconds\":0}'::jsonb");
  const cfg:any={enabled:true,botEnabled:false,serverUrl:base,prefix:'!!'};
  const seat:any={room,url:base+'/v1/rooms/'+room,token,username:'panelhero',city:room,enteredAt:Date.now()-100};
  const session:any={'tab:1':seat,'log:1':[]};
  const tab={id:1,url:'https://stumblechat.com/room/'+room};
  const get=(store:any,key:any)=>key==null?{...store}:typeof key==='string'?{[key]:store[key]}:Array.isArray(key)?Object.fromEntries(key.map(k=>[k,store[k]])):{...key,...Object.fromEntries(Object.keys(key).filter(k=>k in store).map(k=>[k,store[k]]))};
  const listener={addListener(){}};
  const store=(s:any)=>({get:async(k:any)=>structuredClone(get(s,k)),set:async(v:any)=>Object.assign(s,structuredClone(v)),remove:async(k:any)=>delete s[k]});
  const chrome={runtime:{id:'fixture',getURL:(f:string)=>'chrome-extension://fixture/'+f},storage:{local:store(cfg),session:store(session)},tabs:{get:async()=>tab,query:async()=>[tab],sendMessage:async()=>{},onRemoved:listener,onUpdated:listener}};
  const vm=createContext({chrome,DZVMode:require(resolve(root,'mode.js')),fetch,crypto,AbortSignal,URL,console,setTimeout,clearTimeout,setInterval,clearInterval});
  runInContext(readFileSync(resolve(root,'engine.js'),'utf8')+'\nglobalThis.request=engineRequest;globalThis.summary=playerSummary;',vm);
  const sender={id:'fixture',url:chrome.runtime.getURL('sidepanel.html')};
  const browser=await chromium.launch({headless:true,executablePath:process.env.DAYZVIEW_TEST_CHROMIUM,args:['--no-sandbox']});
  try{
    const page=await browser.newPage({viewport:{width:360,height:900}});page.setDefaultTimeout(12000);
    const errors:string[]=[];page.on('pageerror',(e:Error)=>errors.push(e.message));
    const commands:string[]=[];
    await page.exposeFunction('fixtureGet',(area:string,key:any)=>get(area==='local'?cfg:session,key));
    await page.exposeFunction('fixtureSend',async(message:any)=>{
      if(message.op==='command')commands.push(message.payload.text);
      return message.op==='player-summary'?vm.summary(message,sender):vm.request(message,sender);
    });
    await page.addInitScript(({tab}:any)=>{
      const listener={addListener(){}};
      (window as any).chrome={storage:{local:{get:(k:any)=>(window as any).fixtureGet('local',k)},session:{get:(k:any)=>(window as any).fixtureGet('session',k)},onChanged:listener},tabs:{query:async()=>[tab],onActivated:listener,onUpdated:listener},runtime:{getURL:(f:string)=>'https://fixture.test/'+f,sendMessage:(m:any)=>(window as any).fixtureSend(m)}};
    },{tab});
    const types:any={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.png':'image/png'};
    await page.route('https://fixture.test/**',async(route:any)=>{
      const file=resolve(root,'.'+new URL(route.request().url()).pathname);
      if(!file.startsWith(root+'/')||!existsSync(file))return route.fulfill({status:404,body:'Missing'});
      let body:any=readFileSync(file);
      // Simulate the extension origin for local image URLs, not game behavior.
      if(file.endsWith('/visuals.js'))body=body.toString().replaceAll("location.protocol === 'chrome-extension:'","location.hostname === 'fixture.test'");
      return route.fulfill({contentType:types[extname(file)]??'application/octet-stream',body});
    });
    await page.goto('https://fixture.test/sidepanel.html');
    await page.waitForFunction(()=>document.querySelector('#player-summary')?.textContent?.includes('Bank')&&document.querySelector('#where')?.textContent!=='Unknown turf');
    await page.locator('[data-tab="People"]').click();
    await page.waitForFunction(()=>document.querySelector('main')?.textContent?.includes('People in')&&document.querySelector('main [data-cmd^="talk "]'));
    assert.match(await page.locator('.npc-ambition').first().innerText({timeout:3000}),/Goal · .+/);
    await page.locator('[data-tab="Jobs"]').click();
    await page.waitForFunction(()=>document.querySelector('.mission-grid [data-cmd^="gig "]'));
    const first=await page.locator('.mission-grid [data-cmd^="gig "]').first().getAttribute('data-cmd');
    const target=page.locator('[data-cmd="'+first+'"]');
    // One rapid double-click should submit just one action; automatic refresh is silent.
    await target.evaluate((button:any)=>{button.click();button.click();});
    await page.waitForFunction((first:string)=>!document.querySelector('.mission-grid [data-cmd="'+first+'"]')&&document.querySelector('#reply')?.textContent?.toLowerCase().includes('gig'),first,{timeout:8000}).catch(async (e:Error)=>{throw new Error(e.message+'; reply='+await page.locator('#reply').innerText()+'; commands='+commands.join(','));});
    assert.equal(commands.filter(c=>c==='?'+first).length,1);
    const reveal=async(selector:string)=>page.locator(selector).first().evaluate((node:any)=>{for(let p=node.parentElement;p;p=p.parentElement)if(p.tagName==="DETAILS"&&!p.open)p.querySelector("summary").click();});
    await reveal('[data-cmd="apply courier"]');
    await page.locator('[data-cmd="apply courier"]').click();
    await page.waitForFunction(()=>document.querySelector('#reply')?.textContent?.includes('You are now'));
    await reveal('main [data-cmd="work"]');
    await page.locator('main [data-cmd="work"]').click();
    await page.waitForFunction(()=>document.querySelector('#reply')?.textContent?.includes('Shift done'));
    await page.locator('[data-tab="Market"]').click();
    await reveal('[data-cmd="shop"]');
    await page.locator('[data-cmd="shop"]').click();
    await page.waitForFunction(()=>document.querySelector('main')?.textContent?.includes('Last server inventory snapshot'));
    const destination=(await page.locator('#where').textContent())==='Little Italy'?{slug:'downtown',name:'Downtown'}:{slug:'market',name:'Little Italy'};
    await page.locator('.travel-toggle').click();
    await page.locator('#map [data-cmd="go '+destination.slug+'"]').click();
    await page.waitForFunction((name:string)=>document.querySelector('#where')?.textContent===name&&document.querySelector('main')?.textContent?.includes('Last server inventory snapshot'),destination.name);
    await page.locator('nav [data-tab="You"]').click();
    await reveal('[data-cmd="deposit 50"]');
    await page.locator('[data-cmd="deposit 50"]').click();
    await page.waitForFunction(()=>document.querySelector('#player-summary .bank')?.textContent?.includes('$50'));
    // Real persisted jail state, and real release on the next player query.
    const char=await pool.query("SELECT c.id FROM characters c WHERE c.session_nick='PanelHero'");
    const id=char.rows[0].id;
    await pool.query("UPDATE characters SET status='jailed' WHERE id=$1",[id]);
    await pool.query("INSERT INTO jail_records(character_id,sentence_seconds,release_at,status,bail_minor,prior_offences) VALUES($1,135,now()+interval '135 seconds','incarcerated',300,1)",[id]);
    await page.reload();
    await page.waitForFunction(()=>document.querySelector('.jail-hud')?.textContent?.includes('Repeat offence'),null,{timeout:20000});
    assert.match(await page.locator('.jail-hud').innerText(),/Bail \$300/);
    for(const width of [280,360,520]){
      await page.setViewportSize({width,height:900});
      for(const name of ['Streets','Jobs','Power','Market','People','You','Home','Alerts','News']){
        await page.locator('nav [data-tab="'+name+'"]').click();
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,width+' '+name);
        assert.ok(await page.locator('nav').isVisible());
      }
    }
    assert.deepEqual(errors,[]);
    console.log('Browser verified at 280/360/520 pixels; actual HTTP commands:',commands.join(', '));
    await pool.query("UPDATE jail_records SET started_at=now()-interval '136 seconds',release_at=now()-interval '1 second' WHERE character_id=$1",[id]);
    assert.doesNotMatch(await say(room,token,'?me'),/in jail/);
    assert.ok(commands.includes('?hustle')&&commands.includes('?go '+destination.slug)&&commands.includes('?deposit 50'));
  }finally{await browser.close();}
});

test('catalogue requires a player seat, rejects bot tokens and scopes city content',async()=>{
  const token=await claim('catalog_viewer');
  const route=(room:string,t=token)=>call('/v1/rooms/'+room+'/catalog',t);
  assert.equal((await route('alpha')).status,409);
  await enter('alpha',token);
  assert.equal((await route('bravo')).status,409);
  assert.equal((await route('alpha','b'.repeat(32))).status,401);
  const response=await route('alpha');
  assert.equal(response.status,200);
  assert.equal(response.body.catalog.CITY.name,'alpha');
  assert.ok(response.body.catalog.NPCS.every((n:any)=>!Object.hasOwn(n,'account_id')));
  assert.ok(response.body.catalog.ITEMS.some((n:any)=>n.key==='coffee'));
  assert.equal((await call('/v1/rooms/alpha/catalog',token,{})).status,405);
});

test('player panel snapshot is private, read-only and camera levels are city scoped',async()=>{
  const a=await claim('paneltester'),b=await claim('panelpeer'),other=await claim('panelother');
  await enter('panel-city',a);await enter('panel-city',b);await enter('panel-away',other);
  assert.equal((await call('/v1/rooms/panel-city/panel-state',a)).body.joined,false);
  await say('panel-city',a,'?join Panel Tester');await say('panel-city',b,'?join Panel Peer');await say('panel-away',other,'?join Panel Other');
  await say('panel-city',a,'?deposit 50');
  const path='/v1/rooms/panel-city/panel-state';
  assert.equal((await call(path,'bad')).status,401);
  assert.equal((await call(path,other)).status,409);
  const result=await call(path,a);
  assert.equal(result.status,200);
  assert.equal(result.body.profile.name,'Panel Tester');
  assert.equal(result.body.profile.bank,50);
  assert.equal(result.body.profile.wallet,150);
  assert.equal(result.body.availability.officer,false);
  assert.ok(result.body.people.some((p:any)=>p.name==='Panel Peer'&&p.level===1&&!p.npc));
  assert.ok(!result.body.people.some((p:any)=>'wallet' in p||'health' in p||'affinity' in p));
  await call('/v1/rooms/panel-city/leave',b,{});
  const levels=(await call('/v1/rooms/panel-city/events?after=0&levelUser=panelpeer&levelUser=panelother',a)).body.players;
  assert.deepEqual(levels,[{username:'panelpeer',name:'Panel Peer',level:1,health:100,xp:0,experience:0,nextLevelAt:100,healthValue:100,maxHealth:100,district:{slug:'market',name:'Little Italy'},status:'active'},{username:'paneltester',name:'Panel Tester',level:1,health:100,xp:0,experience:0,nextLevelAt:100,healthValue:100,maxHealth:100,district:{slug:'market',name:'Little Italy'},status:'active'}]);
  await say('panel-city',a,'?go downtown');
  await pool.query('UPDATE characters SET health=61,experience=50 WHERE session_nick=$1',['Panel Tester']);
  const updated=(await call('/v1/rooms/panel-city/events?after=0&levelUser=panelpeer',a)).body.players;
  assert.deepEqual(updated.find((p:any)=>p.username==='paneltester'),{username:'paneltester',name:'Panel Tester',level:1,health:61,xp:50,experience:50,nextLevelAt:100,healthValue:61,maxHealth:100,district:{slug:'downtown',name:'Downtown'},status:'active'});
});

test('live player panel command endpoint exposes temporary reserve and fresh vault equipment',async()=>{
 const token=await claim('reservepanel');
 await enter('reserve-city',token);await say('reserve-city',token,'?join Reserve Panel');
 await say('reserve-city',token,'?go downtown');
 const url='/v1/rooms/reserve-city/panel-state';
 const energy=await say('reserve-city',token,'?buy rush-energy');
 assert.match(energy,/Bought.*Rush Energy/);
 const used=await say('reserve-city',token,'?use rush-energy');
 assert.match(used,/Used.*Rush Energy/);
 const state=(await call(url,token)).body;
 assert.ok(state.profile.health>state.profile.maxHealth);
 assert.equal(state.profile.bonusHealth,20);
 assert.ok(!state.availability.inventory.some((i:any)=>i.key==='rush-energy'));
});
