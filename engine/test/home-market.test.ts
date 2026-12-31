import {test} from 'node:test';
import assert from 'node:assert/strict';
import {marketQuote,mortgageQuote,settleRent} from '../src/handlers/estate.ts';
import {raidLoot,raidResult} from '../src/handlers/raids.ts';
import {securityStatus,securityModifiers} from '../src/home-security.ts';
import {DEFAULTS} from '../src/config.ts';
import {parse} from '../src/commands.ts';
import {canUsePublicTransport} from '../src/relay-policy.ts';
test('stable daily market quotes and capped swings',()=>{
  const q=marketQuote(1000,'city','home','2026-12-26',12,75);
  assert.deepEqual(q,marketQuote(1000,'city','home','2026-12-26',12,75));
  assert.ok(q.marketValue>=880&&q.marketValue<=1120);
  assert.equal(q.resale,Math.floor(q.marketValue*.75));
  assert.equal(marketQuote(1000,'c','h','day',0,75).marketValue,1000);
});
test('mortgage and rent: principal plus fee; rent pays debt before income',()=>{
  assert.deepEqual(mortgageQuote(1000,30,10),{down:300,principal:700,mortgage:770});
  assert.deepEqual(settleRent(160,100),{gross:160,debtPaid:100,net:60,mortgage:0});
  assert.deepEqual(settleRent(25,100),{gross:25,debtPaid:25,net:0,mortgage:75});
});
test('property raids take only capped actual vault funds',()=>{
  assert.equal(raidLoot(1000,150,20),150);
  assert.equal(raidLoot(300,150,20),60);
  assert.equal(raidLoot(0,150,20),0);
  assert.equal(raidLoot(20,150,200),20);
});
test('security is deed-scoped, expires without billing, and uses configured prices',()=>{
  const now=Date.UTC(2026,11,26);
  const s=securityStatus({alarm_installed:true,patrol_until:new Date(now+60000)},DEFAULTS,now);
  assert.equal(s.alarm,true);assert.equal(s.patrolActive,true);assert.equal(s.remainingSeconds,60);
  assert.equal(securityStatus({alarm_installed:true,patrol_until:s.patrolUntil},DEFAULTS,now+60000).patrolActive,false);
  assert.equal(securityStatus({},DEFAULTS,now).alarm,false);
  assert.equal(securityStatus({}, {...DEFAULTS,homeAlarmCost:50},now).alarmCost,50);
});
test('alarm and patrol make a simulated raid less likely to succeed, more likely to end in arrest',()=>{
  const results=(alarm:boolean,patrol:boolean,sleeping:boolean)=>{
    let success=0,arrested=0;for(let i=0;i<1000;i++){
      const r=raidResult(i/1000,2,true,sleeping,securityModifiers(alarm,patrol,DEFAULTS));
      if(r==='success')success++;if(r==='arrested')arrested++;
    }return {success,arrested};
  };
  for(const sleeping of [true,false]){
    const bare=results(false,false,sleeping),alarm=results(true,false,sleeping),both=results(true,true,sleeping);
    assert.ok(bare.success>alarm.success&&alarm.success>both.success);
    assert.ok(bare.arrested<alarm.arrested&&alarm.arrested<both.arrested);
    assert.ok(both.success>0);
  }
});
test('home commands use typed shortcuts and stay private across bot transport',()=>{
  assert.equal(parse('?home 3').params.property_id,3);
  assert.equal(parse('?heist username').command.name,'heist.target');
  for(const [cmd,action] of [['home security','estate.security'],['home alarm','estate.alarm'],['home police','estate.patrol'],['home patrol','estate.patrol']]){
    assert.equal(parse('?'+cmd).command.name,action);
    assert.equal(canUsePublicTransport('?'+cmd),false);
  }
  assert.equal(canUsePublicTransport('?heist username'),true);
});
