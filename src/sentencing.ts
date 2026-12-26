import type { Config } from './config.ts';
import { one, all, emit, balance, transfer, wallet, system, type World, type Character, type Ctx } from './core.ts';

export const BAIL_FACTORS:Record<string,number>={market:1,downtown:1.2,docks:1.1,industrial:1.15};
export const districtBail=(base:number,slug:string,percent?:number)=>Math.ceil(base*(percent??Math.round((BAIL_FACTORS[slug]??1)*100))/100);
export const needsHearing=(caseType:string|null,stars:number,prior:number)=>['bank_robbery','fight','burglary','aggravated_burglary','business_robbery'].includes(caseType??'')||(stars>=3&&prior>=1);
export const conviction=(evidence:number,threshold:number)=>evidence>=threshold;

// A recent repeat offence adds a percentage of the underlying sentence.
// The history follows the character across districts/cities, including bail releases.
export function sentenceFor(stars:number, seizedKinds:number, priorOffences:number, config:Config, severityPercent=100) {
  const base = Math.max(1, Math.floor(config.jailSecondsPerStar));
  const prior = Math.max(0,Math.floor(priorOffences));
  const steps = Math.min(prior, Math.max(0,Math.floor(config.jailRepeatMaxSteps)));
  const multiplier = 1 + steps * Math.max(0,config.jailRepeatPercent)/100;
  const units = Math.max(1,Math.floor(stars)) + Math.max(0,Math.floor(seizedKinds));
  const severity=Math.max(1,Math.min(3,severityPercent/100));
  const seconds = Math.min(Math.ceil(Math.max(base,Math.floor(config.jailMaxSeconds))*severity),Math.ceil(units*base*multiplier*severity));
  return { seconds, priorOffences:prior, multiplier, bailCost:Math.max(1,Math.ceil(seconds/base))*Math.max(0,Math.floor(config.bailPerStar)) };
}
export async function jailStatus(w:World, characterId:string) {
  const j = await one(w.db,`SELECT id, sentence_seconds AS "sentenceSeconds", prior_offences AS "priorOffences",
    GREATEST(0,ceil(extract(epoch FROM release_at-clock_timestamp())))::int AS "remainingSeconds", bail_minor AS "bailCost",
    court_phase AS "courtPhase",CASE WHEN hearing_at IS NOT NULL AND court_phase='pending' THEN GREATEST(0,ceil(extract(epoch FROM hearing_at-clock_timestamp())))::int END AS "hearingSeconds"
    FROM jail_records WHERE character_id=$1 AND status='incarcerated' ORDER BY release_at DESC LIMIT 1`,[characterId]);
  if(!j)return null;
  return {...j,bailAllowed:j.courtPhase!=='pending',bailCost:j.bailCost??Math.max(1,Math.ceil(j.sentenceSeconds/w.config.jailSecondsPerStar))*w.config.bailPerStar};
}
export async function court(ctx:Ctx){return {jail:await jailStatus(ctx,ctx.character.id),base:ctx.config.bailPerStar,block:ctx.config.jailSecondsPerStar,rates:(await all(ctx.db,'SELECT slug,bail_percent FROM districts WHERE city_id=$1 ORDER BY shortcut NULLS LAST,slug',[ctx.character.city_id])).map(d=>({slug:d.slug,rate:districtBail(ctx.config.bailPerStar,d.slug,d.bail_percent??100)}))};}

// World lock is held by the caller. Release all expired records together;
// a still-active record must prevent release of a character on a stale record.
export async function releaseDue(w:World,worldId:string,characterId?:string):Promise<Character[]>{
  const hearings=await all(w.db,`SELECT c.*,j.id AS jail_id,j.arrest_id,j.evidence_score,j.deferred_fine_minor
    FROM jail_records j JOIN characters c ON c.id=j.character_id WHERE c.world_id=$1 AND ($2::uuid IS NULL OR c.id=$2)
    AND j.status='incarcerated' AND j.court_phase='pending' AND j.hearing_at<=now()`,[worldId,characterId??null]);
  for(const c of hearings){
    const guilty=conviction(c.evidence_score,w.config.trialEvidenceThreshold);
    if(guilty){
      const fine=Math.min(Number(c.deferred_fine_minor),await balance(w,worldId,wallet(c.id)));
      await transfer(w,worldId,'court.fine',wallet(c.id),system('fines'),fine);
      await w.db.query("UPDATE jail_records SET court_phase='convicted',deferred_fine_minor=0 WHERE id=$1",[c.jail_id]);
      await emit(w,c,'court.verdict',`⚖️ Convicted · Fine ${fine} · Time served credited. Bail or finish your sentence.`);
    }else{
      await w.db.query("UPDATE jail_records SET court_phase='dismissed',deferred_fine_minor=0,release_at=GREATEST(started_at,now()) WHERE id=$1",[c.jail_id]);
      await w.db.query("UPDATE arrests SET status='dismissed' WHERE id=$1",[c.arrest_id]);
      await emit(w,c,'court.verdict','⚖️ Case dismissed for insufficient evidence. Released without a fine.');
    }
  }
  const {rows:freed}=await w.db.query(`WITH done AS (
    UPDATE jail_records j SET status='released', released_at=clock_timestamp() FROM characters c
    WHERE j.character_id=c.id AND c.world_id=$1 AND ($2::uuid IS NULL OR c.id=$2)
      AND j.status='incarcerated' AND j.court_phase<>'pending' AND j.release_at<=now()
    RETURNING j.character_id,j.arrest_id
  ), arrests_done AS (
    UPDATE arrests SET status='released' WHERE status='active' AND id IN (SELECT arrest_id FROM done)
  )
  UPDATE characters c SET status='active' WHERE c.status='jailed' AND c.id IN (SELECT character_id FROM done)
    AND NOT EXISTS (SELECT 1 FROM jail_records j WHERE j.character_id=c.id AND j.status='incarcerated'
      AND (j.release_at>now() OR j.court_phase='pending'))
    RETURNING c.*`,[worldId,characterId??null]);
  for(const c of freed)await emit(w,c,'police.released','🔓 You are out of jail');
  return freed;
}
