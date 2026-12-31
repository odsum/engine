import {recoveringSql} from './ambitions.ts';
import {all,one,emit,balance,transfer,wallet,between,type World,type Ctx} from './core.ts';
import {remember} from './relationships.ts';
import {gear} from './gear.ts';
import {recordCrime} from './handlers/crime.ts';

// A business has a single persistent protector. Only bosses in its district
// establish protection; police stations and banks do not receive gang protection.
export async function protectBusinesses(w:World,cityId:string){
  await w.db.query(`INSERT INTO business_protection(business_id,boss_id)
    SELECT b.id,p.id FROM businesses b
    JOIN LATERAL (SELECT c.id FROM characters c JOIN player_accounts a ON a.id=c.account_id
      WHERE c.city_id=b.city_id AND c.district_id=b.district_id AND a.is_npc AND a.status='active'
      AND c.status='active' AND c.npc_role IN ('boss','kingpin') ORDER BY c.level DESC,c.id LIMIT 1) p ON true
    WHERE b.city_id=$1 AND b.status='open' AND b.business_key NOT IN ('bank','street-market')
    ON CONFLICT (business_id) DO NOTHING`,[cityId]);
}
export async function rememberBusinessRaid(ctx:Ctx,businessId:string){
  const c=ctx.character;
  await protectBusinesses(ctx,c.city_id);
  const boss=await one(ctx.db,`SELECT c.id,c.name FROM business_protection p JOIN characters c ON c.id=p.boss_id
    WHERE p.business_id=$1 AND c.id<>$2 AND c.city_id=$3`,[businessId,c.id,c.city_id]);
  if(!boss)return;
  await remember(ctx,boss.id,c.id,'robbery');
  await ctx.db.query(`INSERT INTO npc_business_feuds(boss_id,target_id,next_at,expires_at)
    VALUES($1,$2,now()+interval '90 seconds',now()+interval '30 minutes')
    ON CONFLICT(boss_id,target_id) DO UPDATE SET
    raids=CASE WHEN npc_business_feuds.expires_at<=now() THEN 1 ELSE npc_business_feuds.raids+1 END,
    attempts=CASE WHEN npc_business_feuds.expires_at<=now() THEN 0 ELSE npc_business_feuds.attempts END,
    next_at=GREATEST(npc_business_feuds.next_at,now()+interval '90 seconds'),
    expires_at=now()+interval '30 minutes'`,[boss.id,c.id]);
  await emit(ctx,c,'npc.protection.warning',`⚠️ This business is protected by ${boss.name}. Their crew will remember this raid.`);
}
export function feudLimit(raids:number){return raids>=2?3:2;}
// At most one retaliation per cycle, in the same district, against a recently
// active eligible player. Retaliation shares the normal NPC victim cooldown.
export async function retaliate(w:World,cityId:string,eligibleIds:string[]){
  if(!eligibleIds.length)return false;
  const f=await one(w.db,`SELECT f.*,b.name AS boss_name,t.district_id,t.world_id,t.name AS target_name,t.health,t.level
    FROM npc_business_feuds f JOIN characters b ON b.id=f.boss_id JOIN characters t ON t.id=f.target_id
    WHERE b.city_id=$1 AND t.city_id=$1 AND b.status='active' AND t.status='active' AND t.id=ANY($2::uuid[])
      AND f.expires_at>now() AND f.next_at<=now() AND f.attempts<CASE WHEN f.raids>=2 THEN 3 ELSE 2 END
      AND NOT EXISTS(SELECT 1 FROM cooldowns cd WHERE cd.character_id=t.id AND cd.action_key='npc.victim' AND cd.available_at>now())
    ORDER BY f.next_at LIMIT 1`,[cityId,eligibleIds]);
  if(!f)return false;
  const actors=await all(w.db,`SELECT c.* FROM characters c JOIN player_accounts a ON a.id=c.account_id
      JOIN organization_members m ON m.character_id=c.id AND m.status='active'
      JOIN organizations o ON o.id=m.organization_id AND o.status='active'
    WHERE o.founder_character_id=$1 AND c.id<>$1 AND c.city_id=$2 AND c.district_id=$3 AND c.status='active'
      AND a.is_npc AND a.status='active' AND NOT ${recoveringSql} AND c.npc_role='criminal' ORDER BY c.id`,[f.boss_id,cityId,f.district_id]);
  let actor;
  if(f.raids>=2&&f.attempts>=2)actor=await one(w.db,`SELECT * FROM characters c WHERE id=$1 AND district_id=$2 AND status='active' AND NOT ${recoveringSql}`,[f.boss_id,f.district_id]);
  else actor=actors[between(w.rng,0,Math.max(0,actors.length-1))];
  // No teleport through the city. A future encounter can occur when the crew
  // and the player meet again. No crew means no first-round retaliation.
  if(!actor)return false;
  const defence=(await gear(w,f.target_id)).defence,attack=(await gear(w,actor.id)).attack;
  const won=w.rng()<Math.max(.10,Math.min(.75,.45+(actor.level-f.level)*.015+(attack-defence)*.025));
  const loss=won?Math.max(0,Math.min(w.config.npcLossCap,Math.floor(await balance(w,f.world_id,wallet(f.target_id))*w.config.npcLossPercent/100))):0;
  if(loss)await transfer(w,f.world_id,'npc.feud',wallet(f.target_id),wallet(actor.id),loss);
  if(won&&f.health>20)await w.db.query('UPDATE characters SET health=GREATEST(20,health-$2) WHERE id=$1',[f.target_id,between(w.rng,5,12)]);
  await w.db.query(`UPDATE npc_business_feuds SET attempts=attempts+1,next_at=now()+make_interval(secs=>$3::int) WHERE boss_id=$1 AND target_id=$2`,[f.boss_id,f.target_id,w.config.npcVictimCooldownSeconds]);
  await w.db.query(`INSERT INTO cooldowns(character_id,action_key,available_at) VALUES($1,'npc.victim',now()+make_interval(secs=>$2::int))
    ON CONFLICT(character_id,action_key) DO UPDATE SET available_at=EXCLUDED.available_at`,[f.target_id,w.config.npcVictimCooldownSeconds]);
  await recordCrime(w,actor,'fight',won?'success':'failed',12,true,f.target_id);
  await emit(w,actor,'npc.crew.retaliated',`📰 ${actor.name} confronted ${f.target_name} over a business raid.`,'public');
  await emit(w,{id:f.target_id,world_id:f.world_id,city_id:cityId},'npc.protection.retaliation',`⚠️ ${actor.name} tried to settle a score.${won?' Lost '+loss+' credits.':' You got away.'}`);
  return true;
}
