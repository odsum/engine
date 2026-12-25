import type { Config } from './config.ts';
import { one, emit, type World, type Character } from './core.ts';

// A recent repeat offence adds a percentage of the underlying sentence.
// The history follows the character across districts/cities, including bail releases.
export function sentenceFor(stars:number, seizedKinds:number, priorOffences:number, config:Config) {
  const base = Math.max(1, Math.floor(config.jailSecondsPerStar));
  const prior = Math.max(0,Math.floor(priorOffences));
  const steps = Math.min(prior, Math.max(0,Math.floor(config.jailRepeatMaxSteps)));
  const multiplier = 1 + steps * Math.max(0,config.jailRepeatPercent)/100;
  const units = Math.max(1,Math.floor(stars)) + Math.max(0,Math.floor(seizedKinds));
  const seconds = Math.min(Math.max(base,Math.floor(config.jailMaxSeconds)),Math.ceil(units*base*multiplier));
  return { seconds, priorOffences:prior, multiplier, bailCost:Math.max(1,Math.ceil(seconds/base))*Math.max(0,Math.floor(config.bailPerStar)) };
}
export async function jailStatus(w:World, characterId:string) {
  const j = await one(w.db,`SELECT id, sentence_seconds AS "sentenceSeconds", prior_offences AS "priorOffences",
    GREATEST(0,ceil(extract(epoch FROM release_at-clock_timestamp())))::int AS "remainingSeconds", bail_minor AS "bailCost"
    FROM jail_records WHERE character_id=$1 AND status='incarcerated' ORDER BY release_at DESC LIMIT 1`,[characterId]);
  if(!j)return null;
  return {...j,bailCost:j.bailCost??Math.max(1,Math.ceil(j.sentenceSeconds/w.config.jailSecondsPerStar))*w.config.bailPerStar};
}

// World lock is held by the caller. Release all expired records together;
// a still-active record must prevent release of a character on a stale record.
export async function releaseDue(w:World,worldId:string,characterId?:string):Promise<Character[]>{
  const {rows:freed}=await w.db.query(`WITH done AS (
    UPDATE jail_records j SET status='released', released_at=clock_timestamp() FROM characters c
    WHERE j.character_id=c.id AND c.world_id=$1 AND ($2::uuid IS NULL OR c.id=$2)
      AND j.status='incarcerated' AND j.release_at<=now()
    RETURNING j.character_id,j.arrest_id
  ), arrests_done AS (
    UPDATE arrests SET status='released' WHERE status='active' AND id IN (SELECT arrest_id FROM done)
  )
  UPDATE characters c SET status='active' WHERE c.status='jailed' AND c.id IN (SELECT character_id FROM done)
    AND NOT EXISTS (SELECT 1 FROM jail_records j WHERE j.character_id=c.id AND j.status='incarcerated'
      AND j.release_at>now())
    RETURNING c.*`,[worldId,characterId??null]);
  for(const c of freed)await emit(w,c,'police.released','🔓 You are out of jail');
  return freed;
}
