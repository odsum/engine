import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {existsSync} from 'node:fs';
import {toText} from '../src/format.ts';
import {COMMANDS,parse,commandSuggestions} from '../src/commands.ts';

test('every registered action and every text alias has matching validated JSON/text arguments',()=>{
  const aliases=new Set<string>(),names=new Set<string>();
  for(const c of COMMANDS){
    assert.ok(!names.has(c.name),c.name);names.add(c.name);
    const params=Object.fromEntries(Object.entries(c.parameters).map(([key,rule])=>[key,rule.type==='integer'?3:'Sample Name']));
    const args=Object.values(params).map(v=>typeof v==='string'?'"'+v+'"':String(v)).join(' ');
    for(const a of c.aliases){
      assert.ok(!aliases.has(a),a);aliases.add(a);
      const parsed=parse('?'+a.toUpperCase()+(args?' '+args:''));
      assert.equal(parsed.command.name,c.name,a);assert.deepEqual(parsed.params,params,a);
    }
    const structured=parse({action:c.name,parameters:params});
    assert.equal(structured.command.name,c.name);assert.deepEqual(structured.params,params);
    assert.ok(c.allowedStates.includes('active'),c.name);
    if(c.type==='query')assert.ok(c.allowedStates.includes('jailed'),c.name);
    else if(c.name!=='police.bail')assert.ok(!c.allowedStates.includes('jailed'),c.name);
  }
  assert.ok(aliases.size>60);assert.ok(names.size>50);
});
test('invalid prefixes, malformed quotes and out-of-range quantities are rejected',()=>{
  for(const value of ['!deposit 100','?buy "unclosed','?deposit -10','?deposit 1000000001','?work extra','?unknown','?buy coffee 0','?'+ 'a'.repeat(201)])assert.throws(()=>parse(value),undefined,String(value));
  for(const parameters of [{amount:0},{amount:1.5},{amount:'50'},{amount:50,extra:true},[]])assert.throws(()=>parse({action:'bank.deposit',parameters}));
  assert.deepEqual(parse('?buy Double Espresso 3').params,{item:'Double Espresso',quantity:3});
  assert.deepEqual(parse('?buy coffee').params,{item:'coffee'});
});

test('multiword names ending in a number remain intact when quoted',()=>{
  assert.deepEqual(parse('?buy "Coffee 2"').params,{item:'Coffee 2'});
  assert.deepEqual(parse('?buy "Coffee 2" 3').params,{item:'Coffee 2',quantity:3});
  assert.deepEqual(parse('?crew join "North Side Crew"').params,{name:'North Side Crew'});
});
test('all registered aliases pass DAYZVIEW prefix and bot wire validation',{skip:!existsSync(new URL('../../dayzview/command-prefix.js',import.meta.url))},()=>{
  const require=createRequire(import.meta.url);
  const client=require('../../dayzview/command-prefix.js'),bot=require('../../dayzview/bot-policy.js');
  for(const c of COMMANDS)for(const alias of c.aliases){
    const arg=Object.values(c.parameters).map(r=>r.type==='integer'?'3':'"Sample Name"').join(' ');
    const raw=alias+(arg?' '+arg:'');
    for(const prefix of ['$','!','##']){
      const wire=client.parse(prefix+raw,prefix)?.wire;
      assert.equal(wire,'?'+raw,alias);
      assert.equal(bot.command(prefix+raw,prefix),wire,alias);
      assert.equal(parse(wire).command.name,c.name,alias);
    }
  }
});

test('typos, subcommands and missing parameters return bounded registry usage and intent hints',()=>{
  assert.equal(commandSuggestions('?gigg 33')[0],'?gig <mission_id>');
  assert.equal(commandSuggestions('?bank withdra')[0],'?bank withdraw <amount>');
  assert.deepEqual(commandSuggestions('?buy'),['?buy <item> [quantity]']);
  assert.ok(commandSuggestions('?heist').includes('?heist plan'));
  assert.equal(commandSuggestions('?rob bank')[0],'?heist plan');
  assert.deepEqual(commandSuggestions('?zzzzzzzzzz'),['?help full']);
  assert.deepEqual(commandSuggestions({action:'shop.buy',parameters:{}}),['?buy <item> [quantity]']);
});

test('usage rendering uses the selected display prefix',()=>{
  const formatted=toText({success:false,action:null,error:{code:'INVALID_COMMAND',details:{usage:commandSuggestions('?gigg 33')}}},'$');
  assert.match(formatted,/\$gig <mission_id>/);
  assert.ok(!formatted.includes('?gig'));
});
