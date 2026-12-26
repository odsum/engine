import { DISTRICTS, ITEMS } from './content.ts';
import { wireCommand } from './command-text.ts';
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
    commands: COMMANDS.map((c) => `${wireCommand(c.aliases[0])}${Object.entries(c.parameters).map(([k, r]) => r.optional ? ` [${k}]` : ` <${k}>`).join('')}`) })),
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
  def('talk', 'npc.talk', 'Talk to a local NPC', 'query', talk, { target: str }),
  def('look', 'city.look', 'Who and what is here', 'query', city.look),
  def('travel|go', 'city.travel', 'Move district', 'mutation', city.travel, { district: str }, { cooldownKey: 'travelCooldownSeconds' }),
  def('shop', 'shop.list', 'Goods here', 'query', city.shop),
  // Quantity comes first in JSON order but is optional in text: "?buy coffee 3".
  def('buy', 'shop.buy', 'Buy an item', 'mutation', city.buy, { item: str, quantity: qty }),
  def('sell', 'shop.sell', 'Sell an item', 'mutation', city.sell, { item: str, quantity: qty }),
  def('use', 'item.use', 'Use an item', 'mutation', city.use, { item: str }),
  def('bank', 'bank.balance', 'Your bank and wallet balance', 'query', city.profile),
  def('bank deposit|deposit', 'bank.deposit', 'Bank cash', 'mutation', city.deposit, { amount: num }),
  def('bank withdraw|withdraw', 'bank.withdraw', 'Take cash out', 'mutation', city.withdraw, { amount: num }),
  def('weapons|gear', 'gear.list', 'Your equipment', 'query', gear.list),
  def('equip', 'gear.equip', 'Equip an item', 'mutation', gear.equip, { item: str }),
  def('unequip', 'gear.unequip', 'Empty a slot', 'mutation', gear.unequip, { slot: str }),
  def('repair', 'gear.repair', 'Repair equipment', 'mutation', gear.repair, { item: str }),
  def('upgrade', 'gear.upgrade', 'grip, reinforced or lining', 'mutation', gear.upgrade, { upgrade: str, item: str }),
  def('licence|license', 'gear.licence', 'Firearm licence (downtown)', 'mutation', gear.licence),
  def('prices', 'street.prices', 'Street prices', 'query', street.prices),
  def('deal', 'street.deal', 'Sell on the street (dealers)', 'mutation', street.deal, { item: str, quantity: qty }),
  def('skills', 'skills.list', 'Your skill levels', 'query', skills),
  def('academy', 'training.list', 'Community workshops downtown', 'query', training.academy),
  def('train', 'training.train', 'Build a skill at a downtown workshop', 'mutation', training.train, { skill: str }, { cooldownKey: 'trainingCooldownSeconds' }),
  def('properties|property|estate', 'estate.list', 'Your property portfolio', 'query', estate.list),
  def('property buy', 'estate.buy', 'Purchase a local property unit using your bank balance', 'mutation', estate.buy, {property_id:num}),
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
  def('mug', 'crime.mug', 'Rob someone here', 'mutation', crime.mug, { target: str }, { cooldownKey: 'crimeCooldownSeconds' }),
  def('steal', 'crime.steal', 'Shoplift here', 'mutation', crime.steal, {}, { cooldownKey: 'crimeCooldownSeconds' }),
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
  const tokens = [...body.slice(1).matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]);
  const hit = COMMANDS.flatMap((command) => command.aliases.map((a) => ({ command, words: a.split(' ') })))
    .sort((a, b) => b.words.length - a.words.length)
    .find((a) => a.words.every((w, i) => tokens[i]?.toLowerCase() === w));
  if (!hit) throw new GameError('INVALID_COMMAND');
  let args = tokens.slice(hit.words.length);
  const names = Object.keys(hit.command.parameters);
  const raw: Record<string, unknown> = {};
  // A trailing number fills an optional integer, so names with spaces still work.
  const last = names.at(-1);
  if (last && hit.command.parameters[last].optional && args.length > 1 && /^\d+$/.test(args.at(-1)!)) {
    raw[last] = Number(args.pop());
  }
  const required = names.filter((n) => !hit.command.parameters[n].optional);
  if (args.length > required.length) {
    const tail = required.at(-1);
    if (!tail || hit.command.parameters[tail].type !== 'string') throw new GameError('INVALID_ARGUMENT', { reason: 'too many arguments' });
    args = [...args.slice(0, required.length - 1), args.slice(required.length - 1).join(' ')];
  }
  args.forEach((v, i) => {
    raw[required[i]] = hit.command.parameters[required[i]].type === 'integer' && /^\d+$/.test(v) ? Number(v) : v;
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
    if(name==='district'||name==='item'){
      const catalog=name==='district'?DISTRICTS:ITEMS;
      if((typeof v==='string'||typeof v==='number')&&/^\d+$/.test(String(v))){
        const found=catalog.find(x=>x.shortcut===Number(v));
        if(!found)throw new GameError(name==='district'?'UNKNOWN_PLACE':'ITEM_NOT_FOUND');
        v='slug' in found?found.slug:found.key;
      }
    }
    if (v === undefined && rule.optional) continue;
    const ok = rule.type === 'integer' ? Number.isSafeInteger(v) && (v as number) >= 1 && (v as number) <= 1_000_000_000
      : typeof v === 'string' && v.trim().length > 0 && v.length <= 60;
    if (!ok) throw new GameError('INVALID_ARGUMENT', { parameter: name });
    params[name] = v;
  }
  return { command, params };
}
