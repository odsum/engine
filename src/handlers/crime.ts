import {loseUnguardedTurf} from "../ambitions.ts";
import {crewConflict} from '../territory.ts';
import {expirePoliceCases} from '../police-cases.ts';
import {mugValuable} from '../valuables.ts';
import { remember } from '../relationships.ts';
import { sentenceFor, jailStatus, districtBail, needsHearing } from '../sentencing.ts';
import { admit, injuryReason } from '../hospital.ts';
import { renderCommandText } from '../command-text.ts';
// Fights, theft, police work and bank heists.
import { GameError } from '../errors.ts';
import { one, all, emit, audit, between, addHeat, stars, balance, transfer, addItem, grantXp, findHere, isOfficer, npcPocket,
  system, wallet, type Ctx, type World, type Params, type Character } from '../core.ts';
import { gear, wear, confiscate, settleEffects,spendEnergy } from '../gear.ts';
import { learn } from '../skills.ts';

async function civilian(ctx: Ctx) {
  if (await isOfficer(ctx, ctx.character.id)) throw new GameError('OFFICERS_CANNOT');
}

// Streetwise progression is shared across street-crime actions. PvP never
// grants fight/mug XP, so two cooperating accounts cannot farm one another.
async function streetReward(ctx:Ctx,eligible:boolean){
  if(!eligible)return {};
  const c=ctx.character;
  const ready=await ctx.db.query(`INSERT INTO cooldowns(character_id,action_key,available_at)
    VALUES ($1,'crime.progress',now()+make_interval(secs=>$2))
    ON CONFLICT(character_id,action_key) DO UPDATE SET available_at=EXCLUDED.available_at,updated_at=now()
    WHERE cooldowns.available_at<=now() RETURNING action_key`,[c.id,ctx.config.crimeRewardCooldownSeconds]);
  if(!ready.rowCount)return {};
  return {xp:15,skill:await learn(ctx,'streetwise',12),...await grantXp(ctx,c.id,15)};
}

// Every crime leaves a record. A witness also opens a case against the suspect.
export async function recordCrime(w: World, c: Character, type: 'fight' | 'theft' | 'bank_robbery' | 'other' | 'burglary' | 'aggravated_burglary' | 'business_robbery',
  outcome: string, heat: number, witnessed: boolean, victimId?:string, metadata:object={}) {
  const crime = await one(w.db,
    `INSERT INTO crime_records(world_id, city_id, district_id, primary_character_id, crime_type, outcome, heat_added, metadata)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [c.world_id, c.city_id, c.district_id, c.id, type, outcome, heat, {...metadata,...(victimId?{victimCharacterId:victimId}:{})}]);
  if (witnessed) {
    const k = await one(w.db,
      `INSERT INTO police_cases(world_id, city_id, department_id, crime_record_id, case_type)
       SELECT $1,$2,(SELECT id FROM police_departments WHERE city_id=$2 LIMIT 1),$3,$4 RETURNING id, code`,
      [c.world_id, c.city_id, crime.id, type]);
    await w.db.query(`INSERT INTO police_case_suspects(case_id, character_id, suspicion_score, status) VALUES ($1,$2,$3,'person_of_interest')`,
      [k.id, c.id, between(w.rng, 25, 45)]);
    await emit(w, c, 'police.case.opened', `🗂️ New case ${k.code==null?'queued':'#'+k.code}: ${type.replace('_', ' ')}`, 'police_private');
  }
  await addHeat(w, c, heat);
  return crime.id as string;
}

export async function fight(ctx: Ctx, p: Params) {
  await civilian(ctx);
  const c = ctx.character, t = await findHere(ctx, p.target);
  if (c.health < 20 || t.health < 20) throw new GameError('TOO_HURT');
  await settleEffects(ctx, c.world_id);
  const me = await gear(ctx, c.id), them = await gear(ctx, t.id);
  const mine = c.level * 2 + me.attack + me.defence + between(ctx.rng, 1, 20);
  const theirs = t.level * 2 + them.attack + them.defence + between(ctx.rng, 1, 20);
  const won = mine >= theirs;
  const [hit, taken] = won ? [me, them] : [them, me];
  const damage = Math.max(5, between(ctx.rng, 15, 30) + Math.floor(hit.attack / 2) - Math.floor(taken.defence / 2));
  const injured=won?t:c;
  const hp=await one(ctx.db,'UPDATE characters SET health=GREATEST(health-$2,1) WHERE id=$1 RETURNING health', [injured.id, damage]);
  await spendEnergy(ctx,won?c.id:t.id);
  const reason=injuryReason(hp.health,hit.firearm,ctx.config.hospitalKnockoutHealth);
  const hospital=reason?await admit(ctx,injured,reason):null;
  await wear(ctx, c.id);
  await wear(ctx, t.id);
  // Gunfire is always noticed.
  await recordCrime(ctx, c, 'fight', won ? 'success' : 'failed', me.firearm ? 23 : 8, me.firearm || ctx.rng() < ctx.config.witnessChance,t.id);
  const memory=t.is_npc?await remember(ctx,t.id,c.id,'fight'):null;
  await crewConflict(ctx,t.id);
  const xp = await streetReward(ctx,won&&t.is_npc);
  if(!t.is_npc)await emit(ctx,t,'crime.attacked',won?`🥊 ${c.name} attacked you. You lost ${damage} health.`:`🥊 ${c.name} attacked you. You fought them off.`);
  await emit(ctx, c, 'crime.fight', `🥊 ${c.name} attacked ${t.name} and ${won ? 'won' : 'lost'}`, 'public');
  return { target: t.name, won, damage, weapons: me.items, hospital, ...(memory?{relationship:memory.relationship}:{}), ...xp };
}

export async function mug(ctx: Ctx, p: Params) {
  await civilian(ctx);
  const c = ctx.character, t = await findHere(ctx, p.target);
  const me = await gear(ctx, c.id), them=await gear(ctx,t.id);
  const chance=Math.max(.05,Math.min(.95,ctx.config.mugChance+(me.attack-them.defence)*.015+(c.level-t.level)*.005));
  const won = ctx.rng() < chance;
  let loot = 0, valuable:string|undefined,lootStorage:string|undefined;
  if (won) {
    // Only actual carried assets can be taken; no bank or vault access.
    const cash = t.is_npc ? await npcPocket(ctx,t) : await balance(ctx, c.world_id, wallet(t.id));
    loot = Math.min(cash, between(ctx.rng, 20, 80));
    await transfer(ctx, c.world_id, 'crime.mug', wallet(t.id), wallet(c.id), loot);
    const receipt=await mugValuable(ctx,t.id,c.id);valuable=receipt?.name;lootStorage=receipt?.storage;
  }
  if(!t.is_npc)await emit(ctx,t,'crime.mugged',won?`😠 ${c.name} mugged you for ${loot}${valuable?' and '+valuable:''}. Bank and home vault untouched.`:`🚨 ${c.name} tried to rob you. You got away.`);
  await spendEnergy(ctx,c.id);await spendEnergy(ctx,t.id);
  await wear(ctx,c.id);await wear(ctx,t.id);
  await recordCrime(ctx, c, 'theft', won ? 'success' : 'failed', (won ? 14 : 8) + (me.firearm ? 15 : 0), me.firearm || ctx.rng() < ctx.config.witnessChance,t.id,{valuable});
  const memory=t.is_npc?await remember(ctx,t.id,c.id,'mug'):null;
  await crewConflict(ctx,t.id);
  return { target: t.name, won, loot, valuable, lootStorage, ...(memory?{relationship:memory.relationship}:{}), ...await streetReward(ctx,won&&t.is_npc&&loot>0) };
}

export async function steal(ctx: Ctx) {
  await civilian(ctx);
  const c = ctx.character;
  const goods = await one(ctx.db,
    `SELECT b.id AS business_id, b.name AS shop, i.id AS item_id, i.name FROM businesses b
     JOIN business_inventory bi ON bi.business_id=b.id JOIN items i ON i.id=bi.item_id
     WHERE b.district_id=$1 AND bi.quantity>0 AND bi.unit_price_minor>0 AND NOT (i.metadata ?| array['slot','substance','growSeed'])
     ORDER BY random() LIMIT 1`, [c.district_id]);
  if (!goods) throw new GameError('NOTHING_TO_STEAL');
  const won = ctx.rng() < ctx.config.stealChance;
  if (won) {
    await ctx.db.query('UPDATE business_inventory SET quantity=quantity-1 WHERE business_id=$1 AND item_id=$2',
      [goods.business_id, goods.item_id]);
    await addItem(ctx, c.id, goods.item_id, 1);
  }
  await recordCrime(ctx, c, 'theft', won ? 'success' : 'failed', won ? 10 : 15, !won || ctx.rng() < ctx.config.witnessChance);
  return { shop: goods.shop, item: goods.name, won, ...await streetReward(ctx,won) };
}

// ---- police ----
async function officer(ctx: Ctx) {
  await expirePoliceCases(ctx,ctx.character.world_id);
  if (!(await isOfficer(ctx, ctx.character.id))) throw new GameError('FORBIDDEN', { reason: 'police only' });
}

export async function cases(ctx: Ctx) {
  await officer(ctx);
  await ctx.db.query('SELECT promote_case_codes($1)',[ctx.character.city_id]);
  await audit(ctx, ctx.character, 'police.cases.view');
  return { cases: await all(ctx.db,
    `SELECT k.code, k.case_type AS type, COALESCE(c.session_nick,c.name) AS suspect, s.suspicion_score AS suspicion, d.name AS "lastSeen"
     FROM police_cases k JOIN police_case_suspects s ON s.case_id=k.id JOIN characters c ON c.id=s.character_id
     JOIN districts d ON d.id=c.district_id
     WHERE k.city_id=$1 AND k.code IS NOT NULL AND c.city_id=$1 AND c.status='active' AND k.status IN ('open','active') AND s.status<>'cleared' AND c.id<>$2 ORDER BY s.suspicion_score DESC, k.code DESC LIMIT 8`,
    [ctx.character.city_id, ctx.character.id]) };
}

export async function investigate(ctx: Ctx, p: Params) {
  await officer(ctx);
  const k = await one(ctx.db,
    `SELECT k.id, k.code, s.character_id, s.suspicion_score, COALESCE(c.session_nick,c.name) AS name FROM police_cases k
     JOIN police_case_suspects s ON s.case_id=k.id JOIN characters c ON c.id=s.character_id
     WHERE k.code=$1 AND k.city_id=$2 AND c.city_id=$2 AND c.status='active' AND s.status<>'cleared' AND k.status IN ('open','active') AND c.id<>$3 ORDER BY s.suspicion_score DESC,c.id LIMIT 1`,
    [p.case_id, ctx.character.city_id, ctx.character.id]);
  if (!k) throw new GameError('CASE_NOT_FOUND');
  const suspicion = Math.min(100, k.suspicion_score + between(ctx.rng, 15, 35));
  await ctx.db.query(`UPDATE police_case_suspects SET suspicion_score=$3, status=$4, updated_at=now() WHERE case_id=$1 AND character_id=$2`,
    [k.id, k.character_id, suspicion, suspicion >= ctx.config.arrestSuspicion ? 'prime_suspect' : 'active_suspect']);
  await ctx.db.query(`UPDATE police_cases SET status='active' WHERE id=$1`, [k.id]);
  await audit(ctx, ctx.character, 'police.investigate', k.id, { suspicion });
  return { code: k.code, suspect: k.name, suspicion, canArrest: suspicion >= ctx.config.arrestSuspicion };
}

export async function search(ctx: Ctx, p: Params) {
  await officer(ctx);
  const t = await findHere(ctx, p.target);
  const reason = (await stars(ctx, t.id)) > 0 || await one(ctx.db, `SELECT 1 FROM police_case_suspects s JOIN police_cases k ON k.id=s.case_id
    WHERE s.character_id=$1 AND k.status IN ('open','active')`, [t.id]);
  if (!reason) throw new GameError('NO_GROUNDS');
  if (await one(ctx.db, `SELECT 1 FROM cooldowns WHERE character_id=$1 AND action_key='searched' AND available_at>now()`, [t.id]))
    throw new GameError('COOLDOWN_ACTIVE');
  await ctx.db.query(`INSERT INTO cooldowns(character_id, action_key, available_at) VALUES ($1,'searched',now()+interval '5 minutes')
    ON CONFLICT (character_id, action_key) DO UPDATE SET available_at=EXCLUDED.available_at`, [t.id]);
  const seized = await confiscate(ctx, t.id, false);
  if (seized.length) await recordCrime(ctx, t, 'other', 'interrupted', 10, true);
  if(t.is_npc)await remember(ctx,t.id,ctx.character.id,'search');
  await audit(ctx, ctx.character, 'police.search', t.id, { seized });
  await emit(ctx, t, 'police.searched', seized.length ? `👮 You were searched and lost ${seized.join(', ')}` : '👮 You were searched');
  return { suspect: t.name, seized };
}

// Shared by player officers, NPC police and failed heists.
export async function jail(w: World, suspect: Character, caseId: string | null, officerId: string | null, reason: string, officerName?:string) {
  // Both NPC and player arrests share one world-locked path.
  const claimed=await one(w.db,`UPDATE characters SET status='jailed' WHERE id=$1 AND status='active' RETURNING id`,[suspect.id]);
  if(!claimed)throw new GameError('IN_JAIL');
  if(suspect.npc_role)await loseUnguardedTurf(w,suspect);
  const history=await one(w.db,`SELECT count(*) AS n FROM jail_records j LEFT JOIN arrests a ON a.id=j.arrest_id
    WHERE j.character_id=$1 AND j.status='released' AND a.status IS DISTINCT FROM 'dismissed'
      AND j.started_at>=clock_timestamp()-make_interval(days=>$2::int)`,[suspect.id,Math.max(0,Math.floor(w.config.jailRepeatWindowDays))]);
  const level = Math.max(1, await stars(w, suspect.id));
  const seized = await confiscate(w, suspect.id, true);
  await w.db.query(`UPDATE licences SET status='revoked', revoked_at=now() WHERE character_id=$1 AND status='active'`, [suspect.id]);
  const evidence=caseId?await one(w.db,`SELECT k.case_type,s.suspicion_score FROM police_cases k JOIN police_case_suspects s ON s.case_id=k.id WHERE k.id=$1 AND s.character_id=$2`,[caseId,suspect.id]):null;
  const caseType=reason==='heist_caught'?'bank_robbery':evidence?.case_type??null;
  const sentence = sentenceFor(level,seized.length,Number(history.n),w.config,caseType==='aggravated_burglary'?w.config.sleepingBurglarySentencePercent:100);
  const {seconds,priorOffences}=sentence;
  const district=await one(w.db,'SELECT slug,bail_percent FROM districts WHERE id=$1',[suspect.district_id]);
  const bailCost=districtBail(sentence.bailCost,district?.slug??'market',district?.bail_percent??100);
  const hearing=needsHearing(caseType,level,priorOffences);
  const hearingSeconds=hearing?Math.max(1,Math.floor(w.config.trialHearingSeconds)):0;
  const evidenceScore=['heist_caught','property_heist_caught'].includes(reason)?100:Math.min(100,Math.max(0,Number(evidence?.suspicion_score??100)));
  const cash = await balance(w, suspect.world_id, wallet(suspect.id));
  const fine = Math.min(cash, level * w.config.finePerStar);
  const arrest = await one(w.db,
    `INSERT INTO arrests(case_id, character_id, officer_id, reason_code) VALUES ($1,$2,$3,$4) RETURNING id`,
    [caseId, suspect.id, officerId, reason]);
  await w.db.query(`INSERT INTO jail_records(arrest_id, character_id, sentence_seconds, release_at, bail_minor, prior_offences,court_phase,hearing_at,evidence_score,deferred_fine_minor)
    VALUES ($1,$2,$3::int,now()+make_interval(secs => GREATEST($3::int,$7::int)),$4,$5,$6::text,CASE WHEN $7::int>0 THEN now()+make_interval(secs=>$7::int) END,$8,$9)`, [arrest.id, suspect.id, seconds,bailCost,priorOffences,hearing?'pending':'summary',hearingSeconds,evidenceScore,hearing?fine:0]);
  await w.db.query(`UPDATE wanted_status SET heat_score=0, wanted_stars=0, updated_at=now() WHERE character_id=$1`, [suspect.id]);
  await w.db.query(`UPDATE police_cases SET status='closed', closed_at=now() WHERE status IN ('open','active')
    AND id IN (SELECT case_id FROM police_case_suspects WHERE character_id=$1)`, [suspect.id]);
  if(!hearing)await transfer(w, suspect.world_id, 'police.fine', wallet(suspect.id), system('fines'), fine);
  await emit(w, suspect, 'police.arrest.completed', `🚔 ${suspect.name} was arrested${officerName?' by '+officerName:''}: ${hearing?'awaiting court':seconds+'s in jail'}`, 'public');
  await emit(w,suspect,'police.arrest.details',`🚔 ${hearing?'Court hearing in '+hearingSeconds+'s; bail held':'Fined '+fine+' · '+seconds+'s sentence · Bail '+bailCost}${seized.length ? ` · Seized ${seized.join(', ')}` : ''}${priorOffences ? ' · Repeat offence (+'+Math.round((sentence.multiplier-1)*100)+'%)':''}`);
  return { suspect: suspect.name, seconds, fine:hearing?0:fine, priorOffences, bailCost,hearing,hearingSeconds };
}

export async function arrest(ctx: Ctx, p: Params) {
  await officer(ctx);
  const t = await findHere(ctx, p.target);
  const k = await one(ctx.db,
    `SELECT k.id FROM police_cases k JOIN police_case_suspects s ON s.case_id=k.id
     WHERE s.character_id=$1 AND k.status IN ('open','active') AND s.suspicion_score>=$2 AND s.status<>'cleared' AND k.city_id=$3 ORDER BY s.suspicion_score DESC LIMIT 1`,
    [t.id, ctx.config.arrestSuspicion, ctx.character.city_id]);
  if (!k) throw new GameError('NOT_ENOUGH_EVIDENCE');
  const o = await one(ctx.db, `SELECT id FROM police_officers WHERE character_id=$1 AND status='active'`, [ctx.character.id]);
  const result = await jail(ctx, t, k.id, o.id, 'case');
  if(t.is_npc)await remember(ctx,t.id,ctx.character.id,'arrest');
  await transfer(ctx, ctx.character.world_id, 'police.bounty', system('payroll'), wallet(ctx.character.id), ctx.config.arrestBounty);
  const xp = await grantXp(ctx, ctx.character.id, 40, 2);
  await audit(ctx, ctx.character, 'police.arrest', t.id, result);
  const skill=await learn(ctx,'policing',ctx.config.careerSkillXp);
  return { ...result, bounty: ctx.config.arrestBounty, skill, ...xp };
}

export async function bail(ctx: Ctx) {
  const c = ctx.character;
  if (c.status !== 'jailed') throw new GameError('NOT_JAILED');
  const record = await jailStatus(ctx,c.id);
  if (!record) throw new GameError('NOT_JAILED');
  if(!record.bailAllowed)throw new GameError('AWAITING_COURT',{remainingSeconds:record.hearingSeconds});
  const cost = record.remainingSeconds===0 ? 0 : record.bailCost;
  const account = { kind: 'bank' as const, key: c.id };
  const source = (await balance(ctx, c.world_id, account)) >= cost ? account : wallet(c.id);
  await transfer(ctx, c.world_id, 'police.bail', source, system('fines'), cost);
  await ctx.db.query(`WITH done AS (UPDATE jail_records SET status='released', released_at=clock_timestamp()
    WHERE id=$1 RETURNING arrest_id) UPDATE arrests SET status='released' WHERE id IN (SELECT arrest_id FROM done) AND status='active'`, [record.id]);
  await ctx.db.query(`UPDATE characters SET status='active' WHERE id=$1`, [c.id]);
  await audit(ctx, c, 'police.bail', record.id, { cost });
  await emit(ctx,c,'police.released','🔓 You are out of jail');
  return { cost, expired:record.remainingSeconds===0 };
}

// ---- bank heist: ?heist plan -> others ?heist join -> planner ?heist go ----
const planning = (ctx: Ctx) => one(ctx.db,
  `SELECT r.*, b.name AS bank_name, b.difficulty, b.min_reward_minor, b.max_reward_minor, b.business_id
   FROM bank_robberies r JOIN bank_locations b ON b.id=r.bank_id
   WHERE r.city_id=$1 AND r.status='started' AND r.started_at > now() - interval '5 minutes'`, [ctx.character.city_id]);

async function atBank(ctx: Ctx) {
  const b = await one(ctx.db, `SELECT b.* FROM bank_locations b JOIN businesses s ON s.id=b.business_id
    WHERE b.city_id=$1 AND b.active AND s.district_id=$2`, [ctx.character.city_id, ctx.character.district_id]);
  if (!b) throw new GameError('NO_BANK_HERE');
  return b;
}

export async function ready(ctx: Ctx) {
  await civilian(ctx);
  const cd = await one(ctx.db, `SELECT ceil(extract(epoch FROM available_at-now()))::int AS wait FROM cooldowns
    WHERE character_id=$1 AND action_key='heist' AND available_at>now()`, [ctx.character.id]);
  if (cd) throw new GameError('COOLDOWN_ACTIVE', { retryAfterSeconds: cd.wait });
}

export async function heistPlan(ctx: Ctx) {
  await ready(ctx);
  const c = ctx.character, b = await atBank(ctx);
  if (await planning(ctx)) throw new GameError('HEIST_IN_PROGRESS');
  const r = await one(ctx.db,
    `INSERT INTO bank_robberies(bank_id, world_id, city_id, leader_character_id, status, request_id)
     VALUES ($1,$2,$3,$4,'started',$5) RETURNING id`, [b.id, c.world_id, c.city_id, c.id, ctx.requestId]);
  await ctx.db.query('INSERT INTO bank_robbery_participants(robbery_id, character_id, share_percent) VALUES ($1,$2,0)', [r.id, c.id]);
  await emit(ctx, c, 'bank.robbery.planned', renderCommandText(`🤫 ${c.name} is planning a job at ${b.name}. [[heist]] join`), 'public');
  return { bank: b.name };
}

export async function heistJoin(ctx: Ctx) {
  await ready(ctx);
  await atBank(ctx);
  const r = await planning(ctx);
  if (!r) throw new GameError('NO_HEIST');
  const n = await one(ctx.db, `SELECT count(*)::int AS n, bool_or(character_id=$2) AS joined FROM bank_robbery_participants WHERE robbery_id=$1`,
    [r.id, ctx.character.id]);
  if (n.joined) throw new GameError('ALREADY_JOINED');
  if (n.n >= ctx.config.heistMaxCrew) throw new GameError('CREW_FULL');
  await ctx.db.query('INSERT INTO bank_robbery_participants(robbery_id, character_id, share_percent) VALUES ($1,$2,0)',
    [r.id, ctx.character.id]);
  return { crew: n.n + 1 };
}

export async function heistGo(ctx: Ctx) {
  const c = ctx.character, r = await planning(ctx);
  if (!r) throw new GameError('NO_HEIST');
  if (r.leader_character_id !== c.id) throw new GameError('FORBIDDEN', { reason: 'only the planner can start it' });
  await ready(ctx);
  await atBank(ctx);
  // Only people still free and standing at the bank take part.
  const crew: (Character & { picks: boolean })[] = await all(ctx.db,
    `SELECT c.*, EXISTS(SELECT 1 FROM inventory_stacks s JOIN items i ON i.id=s.item_id
        WHERE s.character_id=c.id AND i.item_key='lockpick') AS picks
     FROM bank_robbery_participants p JOIN characters c ON c.id=p.character_id
     WHERE p.robbery_id=$1 AND c.status='active' AND c.district_id=$2
       AND NOT EXISTS(SELECT 1 FROM police_officers o WHERE o.character_id=c.id AND o.status='active')
       AND NOT EXISTS(SELECT 1 FROM cooldowns cd WHERE cd.character_id=c.id AND action_key='heist' AND available_at>now())
     ORDER BY (c.id=$3) DESC, c.name`, [r.id, c.district_id, c.id]);
  await settleEffects(ctx, c.world_id);
  const kit = new Map<string, Awaited<ReturnType<typeof gear>>>();
  for (const m of crew) kit.set(m.id, await gear(ctx, m.id));
  const firepower = [...kit.values()].reduce((s, g) => s + g.attack, 0);
  const armed = [...kit.values()].some((g) => g.firearm);
  const chance = Math.min(0.9, Math.max(0.05, ctx.config.heistBaseChance + ctx.config.heistPerCrew * (crew.length - 1)
    + (crew.some((m) => m.picks) ? 0.1 : 0) + Math.min(0.2, Math.max(0, firepower) * 0.008) + (crew.reduce((s, m) => s + m.level, 0) / crew.length - 1) * 0.02
    - (r.difficulty - 50) / 200));
  const roll = ctx.rng();
  const status = roll < chance * 0.75 ? 'success' : roll < chance ? 'partial_success'
    : roll < chance + (1 - chance) * 0.4 ? 'under_investigation' : roll < chance + (1 - chance) * 0.7 ? 'failed' : 'arrested';
  let total = 0;
  if (status === 'success' || status === 'partial_success') {
    total = between(ctx.rng, r.min_reward_minor, r.max_reward_minor);
    if (status === 'partial_success') total = Math.floor(total / 2);
  }
  const share = Math.floor(total / crew.length);
  const outcome = total ? (status === 'success' ? 'success' : 'partial') : status === 'arrested' ? 'arrested' : 'failed';
  for (const [i, m] of crew.entries()) {
    const paid = i === 0 ? total - share * (crew.length - 1) : share; // planner gets the remainder
    await transfer(ctx, c.world_id, 'bank.robbery', { kind: 'business', key: r.business_id }, wallet(m.id), paid);
    await ctx.db.query('UPDATE bank_robbery_participants SET share_percent=$3, paid_minor=$4 WHERE robbery_id=$1 AND character_id=$2',
      [r.id, m.id, (100 / crew.length).toFixed(2), paid]);
    await ctx.db.query(`INSERT INTO cooldowns(character_id, action_key, available_at) VALUES ($1,'heist',now()+make_interval(secs => $2))
      ON CONFLICT (character_id, action_key) DO UPDATE SET available_at=EXCLUDED.available_at`, [m.id, ctx.config.heistCooldownSeconds]);
    await spendEnergy(ctx,m.id);
    await wear(ctx, m.id);
    // A job that goes wrong gets people hurt; armour softens it.
    if (status === 'failed' || status === 'arrested') {
      await ctx.db.query('UPDATE characters SET health=GREATEST(1, health-$2) WHERE id=$1',
        [m.id, Math.max(0, between(ctx.rng, 15, 35) - kit.get(m.id)!.defence * 3)]);
    }
    await recordCrime(ctx, m, 'bank_robbery', outcome, armed ? 65 : 50, status === 'under_investigation' || ctx.rng() < ctx.config.witnessChance);
    if (status === 'arrested') await jail(ctx, m, null, null, 'heist_caught');
    else if (total) {await grantXp(ctx, m.id, 80, 3);await learn({...ctx,character:m},'streetwise',25);}
  }
  await ctx.db.query('UPDATE bank_robberies SET status=$2, reward_total_minor=$3, completed_at=now(), metadata=$4 WHERE id=$1',
    [r.id, status, total, { roll, chance }]);
  await emit(ctx, c, 'bank.robbery.completed', `🏦 ${r.bank_name} heist: ${status.replaceAll('_', ' ')}, take ${total}`, 'public');
  return { bank: r.bank_name, status, total, crew: crew.map((m) => m.name) };
}

// A case-based police shortcut: investigate, follow the suspect within this city,
// arrest only once evidence is high enough. No arbitrary cross-city arrest.
export async function patrol(ctx:Ctx,p:Params) {
  await officer(ctx);
  const target=await one(ctx.db,`SELECT c.id,COALESCE(c.session_nick,c.name) AS name,c.district_id,c.city_id,c.status FROM police_cases k
    JOIN police_case_suspects s ON s.case_id=k.id JOIN characters c ON c.id=s.character_id
    WHERE k.code=$1 AND k.city_id=$2 AND c.city_id=$2 AND c.id<>$3 AND c.status='active'
    AND s.status<>'cleared' AND k.status IN ('open','active') ORDER BY s.suspicion_score DESC,c.id LIMIT 1`,[p.case_id,ctx.character.city_id,ctx.character.id]);
  if(!target)throw new GameError('CASE_NOT_FOUND');
  const progress=await investigate(ctx,p);
  if(!progress.canArrest)return {...progress,arrested:false};
  await ctx.db.query('UPDATE characters SET district_id=$2,updated_at=now() WHERE id=$1',[ctx.character.id,target.district_id]);
  const result=await arrest({...ctx,character:{...ctx.character,district_id:target.district_id}},{target:target.name});
  const district=await one(ctx.db,'SELECT slug,name FROM districts WHERE id=$1',[target.district_id]);
  return {...progress,...result,arrested:true,district:district.name,districtSlug:district.slug};
}
