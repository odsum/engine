// Server-only city encounters. The tick already holds the world transaction lock.
import { all, one, between, balance, transfer, npcPocket, wallet, emit, type Character, type World } from './core.ts';
import { NPCS } from './content.ts';
import { recordCrime, jail } from './handlers/crime.ts';

export type NpcScope = { activeAccountIds?: string[]; activeCityIds?: string[]; simulateNpc?: boolean };
type Resident = Character & { account_id:string; is_npc:boolean; security_rating:number; last_played_at:Date|null };
const pick = <T>(w:World, list:T[]):T|undefined => list.length ? list[between(w.rng,0,list.length-1)] : undefined;
export function npcLoot(cash:number, cap:number, percent:number) {
  return Math.max(0,Math.min(cash,Math.max(0,Math.floor(cap)),Math.floor(cash*Math.max(0,Math.min(100,percent))/100)));
}
// Carried credits attract attention, bank balances never participate in this calculation.
export const cashRisk = (cash:number) => 1 + Math.min(2, Math.max(0, Math.floor(cash/250)));
export const playerTargetChance = (base:number, risk:number) => base<=0?0:Math.min(1,base+(1-base)*.15*(risk-1));
export function weightedTarget<T>(rng:()=>number, list:T[], weight:(item:T)=>number):T|undefined {
  let roll=rng()*list.reduce((sum,item)=>sum+weight(item),0);
  for(const item of list){roll-=weight(item);if(roll<0)return item;}
  return list.at(-1);
}
export const robberyChance = (security:number) => Math.max(.15, Math.min(.8,.85-security/125));

async function victimCooldown(w:World,v:Character) {
  await w.db.query(`INSERT INTO cooldowns(character_id,action_key,available_at) VALUES ($1,'npc.victim',now()+make_interval(secs=>$2))
    ON CONFLICT(character_id,action_key) DO UPDATE SET available_at=EXCLUDED.available_at`,[v.id,w.config.npcVictimCooldownSeconds]);
}

export async function simulateCity(w:World,worldId:string,scope:NpcScope={}) {
  if(scope.simulateNpc===false)return;
  // One encounter cycle per active city even if a second tick starts or a room registers.
  const cities=await all(w.db,`SELECT id FROM cities WHERE world_id=$1 AND (npc_next_at IS NULL OR npc_next_at<=now())
    AND ($2::uuid[] IS NULL OR id=ANY($2)) ORDER BY id`,[worldId,scope.activeCityIds??null]);
  const names=NPCS.filter(n=>n.role==='criminal').map(n=>n.name);
  for(const city of cities){
    await w.db.query('UPDATE cities SET npc_next_at=now()+make_interval(secs=>$2) WHERE id=$1',[city.id,Math.max(1,w.config.npcCycleSeconds)]);
    const residents:Resident[]=await all(w.db,`SELECT c.*,a.is_npc,d.security_rating FROM characters c JOIN player_accounts a ON a.id=c.account_id
      JOIN districts d ON d.id=c.district_id WHERE c.world_id=$1 AND c.city_id=$2 AND c.status='active' AND a.status='active'
      ORDER BY c.id`,[worldId,city.id]);
    const crooks=residents.filter(c=>c.is_npc&&names.includes(c.name));
    const activity=await all(w.db,`SELECT c.id,
      c.created_at<=now()-make_interval(secs=>$5)
      AND NOT EXISTS(SELECT 1 FROM cooldowns cd WHERE cd.character_id=c.id AND cd.action_key='npc.victim' AND cd.available_at>now())
      AND NOT EXISTS(SELECT 1 FROM police_officers o WHERE o.character_id=c.id AND o.status='active') AS vulnerable
      FROM characters c JOIN player_accounts a ON a.id=c.account_id
      WHERE c.world_id=$1 AND c.city_id=$2 AND c.status='active' AND a.status='active' AND NOT a.is_npc
      AND ($3::uuid[] IS NULL OR c.account_id=ANY($3))
      AND c.last_played_at>=now()-make_interval(secs=>$4)`,
      [worldId,city.id,scope.activeAccountIds??null,w.config.npcRecentSeconds,w.config.npcNewPlayerGraceSeconds]);
    const activeIds=activity.map(r=>r.id);
    const eligibleIds=new Set<string>(activity.filter(r=>r.vulnerable).map(r=>r.id));
    const crook=pick(w,crooks);
    if(crook && w.rng()<w.config.npcCrimeChance){
      const open=await one(w.db,`SELECT count(*) AS n FROM police_case_suspects s JOIN police_cases k ON k.id=s.case_id
        WHERE s.character_id=$1 AND k.status IN ('open','active')`,[crook.id]);
      if(open.n<2){
        // Prefer NPC-on-NPC encounters; only a recently active, unprotected
        // player can be targeted. Movement is within this fictional city.
        const npcVictims=residents.filter(c=>c.is_npc&&c.id!==crook.id&&!names.includes(c.name)&&!NPCS.some(n=>n.name===c.name&&n.role==='police'));
        const humans=residents.filter(c=>eligibleIds.has(c.id));
        const balances=humans.length&&w.config.npcPlayerTargetChance>0 ? await all(w.db,`SELECT l.character_id,COALESCE(SUM(e.amount_minor),0)::bigint AS cash
          FROM ledger_accounts l LEFT JOIN transaction_entries e ON e.ledger_account_id=l.id
          WHERE l.world_id=$1 AND l.account_kind='wallet' AND l.character_id=ANY($2::uuid[])
          GROUP BY l.character_id`,[worldId,humans.map(h=>h.id)]) : [];
        const carried=new Map(balances.map(row=>[row.character_id,Number(row.cash)]));
        const risk=(h:Resident)=>cashRisk(carried.get(h.id)??0);
        const chance=playerTargetChance(w.config.npcPlayerTargetChance,Math.max(1,...humans.map(risk)));
        const victim=w.rng()<chance&&humans.length ? weightedTarget(w.rng,humans,risk) : pick(w,npcVictims);
        if(victim){
          const moved={...crook,district_id:victim.district_id};
          await w.db.query('UPDATE characters SET district_id=$2 WHERE id=$1',[crook.id,victim.district_id]);
          const success=w.rng()<robberyChance(victim.security_rating);
          let loss=0;
          if(success && victim.is_npc){
            // NPC virtual pocket money is funded once on first robbery. Subsequent
            // encounters transfer only its existing wallet balance.
            loss=Math.min(await npcPocket(w,victim),20);
          }else if(success){
            loss=npcLoot(await balance(w,worldId,wallet(victim.id)),w.config.npcLossCap,w.config.npcLossPercent);
          }
          if(loss)await transfer(w,worldId,'npc.robbery',wallet(victim.id),wallet(crook.id),loss);
          const won=loss>0;
          await recordCrime(w,moved,'theft',won?'success':'failed',won?18:10,true,victim.id);
          await emit(w,moved,'npc.crime',`📰 ${crook.name} ${won?'robbed':'tried to rob'} ${victim.name}.`,'public');
          if(!victim.is_npc){
            await victimCooldown(w,victim); // even an attempt gets a respite
            await emit(w,victim,'crime.mugged',won?`🚨 ${crook.name} robbed you of ${loss} credits. Your bank is safe.`:`🚨 ${crook.name} tried to rob you. You got away.`);
          }
        }
      }
    }
    // NPC police work real city cases. At most one patrol intervention per cycle.
    // Heavily wanted active players can be arrested on patrol, but offline users
    // and hosts are excluded. NPC criminals remain eligible while jailed NPCs do not.
    if(w.rng()>=w.config.npcArrestChance)continue;
    const officer=await one(w.db,`SELECT o.id,c.id AS character_id,c.name FROM police_officers o JOIN characters c ON c.id=o.character_id
      JOIN player_accounts a ON a.id=c.account_id JOIN police_departments d ON d.id=o.department_id
      WHERE d.city_id=$1 AND c.city_id=$1 AND c.status='active' AND a.is_npc AND a.status='active' AND o.status='active'
      ORDER BY c.id LIMIT 1`,[city.id]);
    if(!officer)continue;
    const suspects=await all(w.db,`SELECT c.*,a.is_npc,COALESCE(ws.wanted_stars,0) AS wanted,k.case_id,k.suspicion_score
      FROM characters c JOIN player_accounts a ON a.id=c.account_id
      LEFT JOIN wanted_status ws ON ws.character_id=c.id
      LEFT JOIN LATERAL (SELECT s.case_id,s.suspicion_score FROM police_case_suspects s JOIN police_cases pc ON pc.id=s.case_id
        WHERE s.character_id=c.id AND pc.city_id=c.city_id AND pc.status IN ('open','active') AND s.status<>'cleared' AND pc.opened_at<=now()-interval '60 seconds'
        ORDER BY s.suspicion_score DESC,s.case_id LIMIT 1) k ON true
      WHERE c.world_id=$1 AND c.city_id=$2 AND c.status='active' AND a.status='active'
      AND ( (a.is_npc AND c.name=ANY($3)) OR (NOT a.is_npc AND c.id=ANY($4::uuid[])) )
      AND (COALESCE(ws.wanted_stars,0)>=3 OR k.case_id IS NOT NULL)
      ORDER BY (COALESCE(ws.wanted_stars,0)>=3) DESC,a.is_npc DESC,k.suspicion_score DESC NULLS LAST,c.id LIMIT 1`,
      [worldId,city.id,names,activeIds]);
    const suspect=suspects[0];
    if(!suspect)continue;
    await w.db.query('UPDATE characters SET district_id=$2 WHERE id=$1',[officer.character_id,suspect.district_id]);
    if(suspect.wanted<3 && suspect.suspicion_score<w.config.arrestSuspicion){
      const score=Math.min(100,suspect.suspicion_score+25);
      await w.db.query(`UPDATE police_case_suspects SET suspicion_score=$3::integer,status=CASE WHEN $3::integer >= $4::integer THEN 'prime_suspect' ELSE 'active_suspect' END,updated_at=now()
        WHERE case_id=$1 AND character_id=$2`,[suspect.case_id,suspect.id,score,w.config.arrestSuspicion]);
      if(score<w.config.arrestSuspicion)continue;
    }
    await jail(w,suspect,suspect.case_id,officer.id,'npc_patrol',officer.name);
    if(!suspect.is_npc)await victimCooldown(w,suspect);
  }
}
