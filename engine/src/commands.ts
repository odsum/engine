import { wireCommand } from './command-text.ts';
import * as trade from './handlers/trade.ts';
import * as power from './handlers/power.ts';
import * as city from './handlers/city.ts';
import * as jobs from './handlers/jobs.ts';
import * as hustle from './handlers/hustle.ts';
import * as crime from './handlers/crime.ts';
import * as crew from './handlers/crew.ts';
import * as gear from './handlers/gear.ts';
import * as street from './handlers/street.ts';
import * as growing from './handlers/growing.ts';
import { talk, news } from './handlers/social.ts';
import { skills } from './skills.ts';
import * as training from './handlers/training.ts';
import * as raids from './handlers/raids.ts';
import * as vehicles from './handlers/vehicles.ts';
import * as estate from './handlers/estate.ts';
import { status as hospital, treat } from './hospital.ts';
import { court } from './sentencing.ts';
import type { Ctx, Params } from './core.ts';
import type { Config } from './config.ts';
import { GameError } from './errors.ts';

type Rule = { type: 'integer' | 'string'; optional?: boolean };
export type Command = {
  name: string; aliases: string[]; category: string; description: string; type: 'query' | 'mutation';
  parameters: Record<string, Rule>; // order = positional order in text; a final string takes the rest of the line
  allowedStates: string[]; cooldownKey?: keyof Config;
  handler: (ctx: Ctx, params: Params) => Promise<object>;
};

const num: Rule = { type: 'integer' }, str: Rule = { type: 'string' }, qty: Rule = { type: 'integer', optional: true };

function def(usage: string, name: string, description: string, type: 'query' | 'mutation', handler: Command['handler'],
  parameters: Record<string, Rule> = {}, extra: Partial<Command> = {}): Command {
  return { name, aliases: usage.split('|'), category: name.split('.')[0], description, type, handler, parameters,
    allowedStates: type === 'query' ? ['active', 'jailed','hospitalized'] : ['active'], ...extra };
}

export const COMMANDS: Command[] = [
  def('help', 'help.get', 'Quick start guide', 'query', async () => ({})),
  def('help full', 'help.full', 'List commands', 'query', async () => ({
    commands: [wireCommand('join'),...COMMANDS.map(c=>usage(c))] })),
  def('profile|me', 'profile.get', 'Your character', 'query', city.profile),
  def('inventory|inv|bag|bags', 'inventory.list', 'Your items', 'query', city.inventory),
  def('map', 'city.map', 'Districts', 'query', city.map),
  def('ranks|leaderboard', 'power.ranks', 'City XP leaderboard and career champions', 'query', power.ranks),
  def('career', 'power.career', 'Your city rank and strongest skills', 'query', power.career),
  def('event', 'power.event', 'Current city opportunity', 'query', power.event),
  def('challenge', 'power.challenge', 'Complete the current city opportunity', 'mutation', power.challenge),
  def('election', 'power.election', 'Current candidates and elected mayor', 'query', power.election),
  def('campaign', 'power.campaign', 'Run for mayor (City Councillor)', 'mutation', power.campaign),
  def('vote', 'power.vote', 'Cast a private election ballot', 'mutation', power.vote, {candidate:str}),
  def('news', 'city.news', 'Recent city news', 'query', news),
  def('talk', 'npc.talk', 'Talk to a local NPC and build rapport', 'mutation', talk, { target: str }),
  def('look', 'city.look', 'Who and what is here', 'query', city.look),
  def('travel|go', 'city.travel', 'Move district', 'mutation', city.travel, { district: str }, { cooldownKey: 'travelCooldownSeconds' }),
  def('shop', 'shop.list', 'Goods here', 'query', city.shop),
  // Optional quantity follows the item name in text.
  def('buy', 'shop.buy', 'Buy an item', 'mutation', city.buy, { item: str, quantity: qty }),
  def('pawn|shop sell', 'shop.sell', 'Pawn an item at a trading shop, Diamond Pawn or Street Market', 'mutation', trade.pawn, { item: str, quantity: qty }),
  def('market|street market', 'market.list', 'Downtown Street Market · used player goods', 'query', trade.list,{page:qty}),
  def('sell|market sell', 'market.sell', 'List one item for a price at Street Market', 'mutation', trade.sell, {item:str,price:num,quantity:qty}),
  def('market buy|buy listing', 'market.buy', 'Buy a player listing', 'mutation', trade.buy, {offer_id:num}),
  def('market take', 'market.take', 'Quick-buy lowest price item, random seller on ties', 'mutation', trade.quickBuy, {item:str,max_price:qty}),
  def('market cancel|unsell', 'market.cancel', 'Remove your listing', 'mutation', trade.cancel, {offer_id:num}),
  def('gift item', 'trade.item', 'Give an item to another player', 'mutation', trade.giftItem, {target:str,item:str}),
  def('gift', 'trade.gift', 'Give cash to another player', 'mutation', trade.gift, {target:str,amount:num}),
  def('transfer|bank transfer', 'trade.transfer', 'Transfer bank funds to another player', 'mutation', trade.bankTransfer, {target:str,amount:num}),
  def('use', 'item.use', 'Use an item', 'mutation', city.use, { item: str }),
  def('bank', 'bank.balance', 'Your bank and wallet balance', 'query', city.profile),
  def('bank deposit|deposit', 'bank.deposit', 'Bank cash', 'mutation', city.deposit, { amount: num }),
  def('bank withdraw|withdraw', 'bank.withdraw', 'Take cash out', 'mutation', city.withdraw, { amount: num }),
  def('weapons|gear', 'gear.list', 'Your equipment', 'query', gear.list),
  def('equip', 'gear.equip', 'Equip an item', 'mutation', gear.equip, { item: str }),
  def('unequip', 'gear.unequip', 'Unequip by slot, item name or shortcut', 'mutation', gear.unequip, { slot: str }),
  def('repair', 'gear.repair', 'Repair equipment', 'mutation', gear.repair, { item: str }),
  def('upgrade', 'gear.upgrade', 'grip, reinforced or lining', 'mutation', gear.upgrade, { upgrade: str, item: str }),
  def('licence|license', 'gear.licence', 'Firearm licence (downtown)', 'mutation', gear.licence),
  def('prices', 'street.prices', 'Street prices', 'query', street.prices),
  def('deal', 'street.deal', 'Sell on the street (dealers)', 'mutation', street.deal, { item: str, quantity: qty }),
  def('skills', 'skills.list', 'Your skill levels', 'query', skills),
  def('academy', 'training.list', 'Community workshops', 'query', training.academy),
  def('train', 'training.train', 'Build a skill at a workshop', 'mutation', training.train, { skill: str }, { cooldownKey: 'trainingCooldownSeconds' }),
  def('cars|garage','vehicle.list','Vehicle catalog and home garage','query',vehicles.list),
  def('car buy','vehicle.buy','Buy a car and park at home','mutation',vehicles.buy,{item:str}),
  def('car sell','vehicle.sell','Sell a car to the dealership','mutation',vehicles.sell,{code:num}),
  def('car park','vehicle.park','Move a car to your selected home','mutation',vehicles.park,{code:num}),
  def('gym','training.gym','Train conditioning at the Downtown gym','mutation',training.gym,{}, {cooldownKey:'gymCooldownSeconds'}),
  def('properties|property|estate', 'estate.list', 'Your property portfolio', 'query', estate.list),
  def('property buy', 'estate.buy', 'Purchase a local property unit using your bank balance', 'mutation', estate.buy, {property_id:num}),
  def('property mortgage', 'estate.finance', 'Buy property with a down payment and a rent-serviced mortgage', 'mutation', estate.finance, {property_id:num}),
  def('property pay', 'estate.pay', 'Pay down mortgage from bank', 'mutation', estate.pay, {property_id:num,amount:num}),
  def('home status|vault', 'estate.home', 'Your home, vault, bag, equipment and recent incidents', 'query', estate.homeStatus),
  def('home', 'estate.select', 'Choose an owned home base or open its dashboard', 'mutation', estate.selectHome, {property_id:qty}),
  def('home security', 'estate.security', 'Check home security, alarm and police detail', 'query', estate.homeStatus),
  def('home alarm', 'estate.alarm', 'Install a permanent alarm at your selected home', 'mutation', estate.installAlarm),
  def('home police|home patrol', 'estate.patrol', 'Hire a temporary NPC police detail for your selected home', 'mutation', estate.hirePatrol),
  def('home go', 'estate.travel', 'Travel to your home district', 'mutation', estate.goHome),
  def('vault deposit', 'estate.deposit', 'Move wallet cash to the home vault', 'mutation', estate.vaultDeposit, {amount:num}),
  def('vault withdraw', 'estate.withdraw', 'Take cash from the home vault', 'mutation', estate.vaultWithdraw, {amount:num}),
  def('vault store', 'estate.store', 'Store unequipped luxury, weapon or armour in a property vault', 'mutation', estate.vaultStore, {item:str}),
  def('vault take', 'estate.take', 'Retrieve stored gear or luxury into your bag', 'mutation', estate.vaultTake, {item:str}),
  def('property collect', 'estate.collect', 'Collect earned rent into your bank', 'mutation', estate.collect),
  def('property sell', 'estate.sell', 'Sell your deed and collect pending rent', 'mutation', estate.sell, {property_id:num}),
  def('hospital', 'hospital.status', 'Check recovery countdown', 'query', hospital),
  def('hospital treat|treat', 'hospital.treat', 'Use a medical item to shorten recovery once', 'mutation', treat, {item:str},{allowedStates:['active','hospitalized']}),
  def('court', 'police.court', 'Check jail or court hearing status', 'query', court),
  def('grow|grow status', 'grow.list', 'Your virtual grow plots', 'query', growing.list),
  def('grow start', 'grow.start', 'Buy missing game seeds and plant', 'mutation', growing.start, { quantity: num }),
  def('plant|grow plant', 'grow.plant', 'Start game grow plots', 'mutation', growing.plant, { quantity: num }),
  def('harvest|grow harvest', 'grow.harvest', 'Collect a ready game plot', 'mutation', growing.harvest, { plot: num }),
  def('grow abandon', 'grow.abandon', 'Discard one of your game plots', 'mutation', growing.abandon, { plot: num }),
  def('stash', 'stash.list', 'Your stash', 'query', street.stash),
  def('stash put', 'stash.put', 'Hide goods (dealers)', 'mutation', street.put, { item: str, quantity: qty }),
  def('stash take', 'stash.take', 'Collect goods', 'mutation', street.take, { item: str, quantity: qty }),
  def('search', 'police.search', 'Search a suspect (police)', 'mutation', crime.search, { target: str }),
  def('jobs', 'job.list', 'Open jobs', 'query', jobs.jobs),
  def('apply', 'job.apply', 'Take a job', 'mutation', jobs.apply, { job: str }),
  def('work', 'job.work', 'Work a shift', 'mutation', jobs.work, {}, { cooldownKey: 'workCooldownSeconds' }),
  def('quit', 'job.quit', 'Leave your job', 'mutation', jobs.quit),
  def('hustle|hustle list', 'hustle.list', 'Missions', 'query', hustle.list),
  def('gig|hustle run', 'hustle.quick', 'Finish a gig at its NPC contact (buys missing goods)', 'mutation', hustle.quick, { mission_id: num }, { cooldownKey: 'gigCooldownSeconds' }),
  def('hustle accept|accept', 'hustle.accept', 'Accept a mission', 'mutation', hustle.accept, { mission_id: num }, { cooldownKey: 'acceptCooldownSeconds' }),
  def('hustle complete|deliver', 'hustle.complete', 'Complete a mission', 'mutation', hustle.complete, { mission_id: num }),
  def('fight', 'crime.fight', 'Attack someone here', 'mutation', crime.fight, { target: str }, { cooldownKey: 'crimeCooldownSeconds' }),
  def('mug|rob', 'crime.mug', 'Rob someone here', 'mutation', crime.mug, { target: str }, { cooldownKey: 'crimeCooldownSeconds' }),
  def('steal', 'crime.steal', 'Shoplift here', 'mutation', crime.steal, {}, { cooldownKey: 'crimeCooldownSeconds' }),
  def('heist house', 'heist.house', 'Raid a player home in this district', 'mutation', raids.house, {target:str}),
  def('heist business', 'heist.business', 'Raid a local business', 'mutation', raids.business, {target:str}),
  def('heist', 'heist.target', 'Raid a player home or local business by name', 'mutation', raids.target, {target:str}),
  def('heist plan', 'heist.plan', 'Plan a bank job', 'mutation', crime.heistPlan),
  def('heist join', 'heist.join', 'Join the bank job', 'mutation', crime.heistJoin),
  def('heist go', 'heist.go', 'Run the bank job', 'mutation', crime.heistGo),
  def('bail', 'police.bail', 'Pay your way out of jail', 'mutation', crime.bail, {}, { allowedStates: ['jailed', 'active'] }),
  def('cases', 'police.cases', 'Open cases (police)', 'mutation', crime.cases),
  def('investigate', 'police.investigate', 'Work a case (police)', 'mutation', crime.investigate, { case_id: num }, { cooldownKey: 'investigateCooldownSeconds' }),
  def('patrol', 'police.patrol', 'Follow up a case (police)', 'mutation', crime.patrol, { case_id: num }, { cooldownKey: 'investigateCooldownSeconds' }),
  def('arrest', 'police.arrest', 'Arrest someone here (police)', 'mutation', crime.arrest, { target: str }),
  def('crew create', 'crew.create', 'Found a crew', 'mutation', crew.create, { name: str }),
  def('crew invite', 'crew.invite', 'Invite a player', 'mutation', crew.invite, { player: str }),
  def('crew join', 'crew.join', 'Accept an invite', 'mutation', crew.join, { name: str }),
  def('crew leave', 'crew.leave', 'Leave your crew', 'mutation', crew.leave),
  def('crew kick', 'crew.kick', 'Remove a member', 'mutation', crew.kick, { player: str }),
  def('crew|crew info', 'crew.info', 'Your crew', 'query', crew.info),
  def('crew donate', 'crew.donate', 'Add to crew funds', 'mutation', crew.donate, { amount: num }),
  def('crew withdraw', 'crew.withdraw', 'Take crew funds', 'mutation', crew.take, { amount: num }),
];

export type Input = string | { action?: unknown; parameters?: unknown };
export type Parsed = { command: Command; params: Params };

// Exact leading tokens only, longest alias first. No substring matching.
function parseText(text: string): { command: Command; raw: Record<string, unknown> } {
  const body = text.trim();
  if (!body.startsWith('?') || body.length > 200) throw new GameError('INVALID_COMMAND');
  if ((body.match(/"/g)?.length ?? 0) % 2) throw new GameError('INVALID_ARGUMENT', { reason: 'unclosed quote' });
  const parts = [...body.slice(1).matchAll(/"([^"]*)"|(\S+)/g)];
  const tokens = parts.map(m => m[1] ?? m[2]);
  const hit = COMMANDS.flatMap((command) => command.aliases.map((a) => ({ command, words: a.split(' ') })))
    .sort((a, b) => b.words.length - a.words.length)
    .find((a) => a.words.every((w, i) => tokens[i]?.toLowerCase() === w));
  if (!hit) throw new GameError('INVALID_COMMAND');
  let args = tokens.slice(hit.words.length);
  const names = Object.keys(hit.command.parameters);
  const raw: Record<string, unknown> = {};
  // A trailing number fills an optional integer, so names with spaces still work.
  const last = names.at(-1);
  if (last && hit.command.parameters[last].optional && args.length>=names.length && (hit.command.name!=='market.sell'||/^\d+(?:\.\d+)?$/.test(args.at(-2)??'')) && (args.length > 1 || names.length === 1 && args.length === 1) && parts.at(-1)?.[1]===undefined && /^\d+$/.test(args.at(-1)!)) {
    raw[last] = Number(args.pop());
  }
  const required = names.filter((n) => !hit.command.parameters[n].optional);
  if (args.length > required.length) {
    const tail = required.at(-1);
    if (required.length===2 && ['price','amount'].includes(tail??'') && hit.command.parameters[required[0]].type==='string') {
      args=[args.slice(0,-1).join(' '),args.at(-1)!];
    } else {
    if (!tail || hit.command.parameters[tail].type !== 'string') throw new GameError('INVALID_ARGUMENT', { reason: 'too many arguments' });
    args = [...args.slice(0, required.length - 1), args.slice(required.length - 1).join(' ')];
    }
  }
  args.forEach((v, i) => {
    raw[required[i]] = hit.command.parameters[required[i]].type === 'integer' && (/^\d+$/.test(v)||((required[i]==='price'||required[i]==='amount'&&hit.command.category==='trade')&&/^\d+(?:\.\d+)?$/.test(v))) ? Number(v) : v;
  });
  return { command: hit.command, raw };
}

export function parse(input: Input): Parsed {
  let command: Command | undefined, raw: Record<string, unknown>;
  if (typeof input === 'string') ({ command, raw } = parseText(input));
  else {
    command = COMMANDS.find((c) => c.name === input?.action);
    const p = input?.parameters ?? {};
    if (!command) throw new GameError('INVALID_COMMAND');
    if (typeof p !== 'object' || Array.isArray(p)) throw new GameError('INVALID_ARGUMENT');
    raw = p as Record<string, unknown>;
  }
  const extra = Object.keys(raw).find((k) => !Object.hasOwn(command!.parameters, k));
  if (extra) throw new GameError('INVALID_ARGUMENT', { parameter: extra });
  const params: Params = {};
  for (const [name, rule] of Object.entries(command.parameters)) {
    let v = raw[name];
    if((name==='price'||name==='amount'&&command!.category==='trade')&&typeof v==='number'&&Number.isFinite(v))v=Math.floor(v);
    if(name==='district'||name==='item'){
      if(typeof v==='string'&&/^#\d+$/.test(v))v=v.slice(1);
      if((typeof v==='string'||typeof v==='number')&&/^\d+$/.test(String(v))){
        if(!Number.isSafeInteger(Number(v))||Number(v)<1||Number(v)>2147483647)throw new GameError(name==='district'?'UNKNOWN_PLACE':'ITEM_NOT_FOUND');
        v=String(Number(v));
      }
    }
    if (v === undefined && rule.optional) continue;
    if(['mission_id','case_id','plot','offer_id'].includes(name)&&typeof v==='number'&&v>100)throw new GameError('INVALID_ARGUMENT',{parameter:name});
    const ok = rule.type === 'integer' ? Number.isSafeInteger(v) && (v as number) >= 1 && (v as number) <= 1_000_000_000
      : typeof v === 'string' && v.trim().length > 0 && v.length <= 60;
    if (!ok) throw new GameError('INVALID_ARGUMENT', { parameter: name });
    params[name] = v;
  }
  return { command, params };
}

// Usage is generated from the same registry as execution. Never echo raw
// user arguments in a suggestion or guess an executable value.
export function usage(c:Pick<Command,'aliases'|'parameters'>,alias=c.aliases[0]){
  return wireCommand(alias)+Object.entries(c.parameters).map(([key,r])=>r.optional?' ['+key+']':' <'+key+'>').join('');
}
function distance(a:string,b:string){
  const prev=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){let diag=prev[0];prev[0]=i;
    for(let j=1;j<=b.length;j++){const old=prev[j];prev[j]=Math.min(prev[j]+1,prev[j-1]+1,diag+(a[i-1]===b[j-1]?0:1));diag=old;}
  }return prev[b.length];
}
export function commandSuggestions(input:Input):string[]{
  if(typeof input!=='string'){
    const c=COMMANDS.find(c=>c.name===input?.action);
    return c?[usage(c)]:[wireCommand('help full')];
  }
  const tokens=input.trim().slice(1).toLowerCase().split(/\s+/).slice(0,2).map(v=>v.slice(0,40));
  if(tokens[0]==='join')return [wireCommand('join')];
  const options=COMMANDS.flatMap(c=>c.aliases.map(alias=>({c,alias,words:alias.split(' ')})));
  const exact=options.filter(o=>o.words.every((w,i)=>tokens[i]===w)).sort((a,b)=>b.words.length-a.words.length)[0];
  const family=options.filter(o=>o.words.length>1&&o.words[0]===tokens[0]);
  // A subcommand typo is more informative than the bare query alias.
  if(tokens[0]==='heist'&&!tokens[1])return ['?heist <target>','?heist plan','?heist business <target>'];
  if(exact&&(exact.words.length>1||!family.length||!tokens[1]||Object.keys(exact.c.parameters).length))return [usage(exact.c,exact.alias)];
  if(family.length){
    const ordered=tokens[1]?family.sort((a,b)=>distance(tokens[1],a.words[1])-distance(tokens[1],b.words[1])):family;
    return [...new Set(ordered.map(o=>usage(o.c,o.alias)))].slice(0,3);
  }
  if(exact)return [usage(exact.c,exact.alias)];
  const intent:Record<string,string[]>={rob:['heist plan','mug','steal'],robbery:['heist plan','mug'],job:['jobs','apply','work'],hire:['apply','jobs'],heal:['hospital','hospital treat','use'],jail:['court','bail'],money:['bank','deposit','withdraw'],rank:['ranks','career'],mission:['hustle','gig'],missions:['hustle','gig'],traveling:['travel','map'],propertys:['properties'],realestate:['properties','property buy'],jon:['join'],signup:['join'],register:['join']};
  const aliases=intent[tokens[0]];
  if(aliases)return aliases.map(alias=>alias==='join'?wireCommand('join'):usage(options.find(o=>o.alias===alias)!.c,alias));
  const ranked=options.map(o=>({...o,score:distance(tokens[0]??'',o.words[0])})).filter(o=>o.score<=Math.min(3,Math.max(1,Math.floor((tokens[0]?.length??0)/3)))).sort((a,b)=>a.score-b.score||a.words.length-b.words.length);
  const seen=new Set<string>();
  const suggestions:string[]=[];
  for(const o of ranked){if(seen.has(o.c.name))continue;seen.add(o.c.name);suggestions.push(usage(o.c,o.alias));if(suggestions.length===3)break;}
  return suggestions.length?suggestions:[wireCommand('help full')];
}
