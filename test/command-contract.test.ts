import {test} from 'node:test';
import assert from 'node:assert/strict';
import {COMMANDS,parse} from '../src/commands.ts';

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
