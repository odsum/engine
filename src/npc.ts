import {progressCareer,recoveringSql} from "./ambitions.ts";
import {learn,careerSkill} from './skills.ts';
import {crewRetaliation} from './territory.ts';
import {protectBusinesses,retaliate} from './npc-protection.ts';
import {advanceNpcEconomy} from './npc-economy.ts';
import {mugValuable} from './valuables.ts';
import {gear as equippedGear,spendEnergy} from './gear.ts';
// Server-only city encounters. The tick already holds the world transaction lock.
import { all, one, between, balance, transfer, npcPocket, wallet, emit, grantXp, system, type Character, type World } from './core.ts';
import { affinityWeight, relationship, remember } from './relationships.ts';
import { recordCrime, jail } from './handlers/crime.ts';

export type NpcScope = { activeAccountIds?: string[]; activeCityIds?: string[]; simulateNpc?: boolean };
type Resident = Character & { recovering:boolean; account_id:string; is_npc:boolean; security_rating:number; last_played_at:Date|null; npc_role?:string };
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

// An attack advantage helps, but cannot erase district security.
export function encounterChance(security:number,attack:number,defence:number){
  return Math.max(.05,Math.min(.85,robberyChance(security)+Math.min(8,attack)*.015-defence*.02));
}
export function targetWeight(affinity:number,local:boolean,security:number){
  if(relationship(affinity)==='friend')return 0;
  return affinityWeight(affinity)*(local?2:1)*(.5+robberyChance(security));
}

async function victimCooldown(w:World,v:Character) {
  await w.db.query(`INSERT INTO cooldowns(character_id,action_key,available_at) VALUES ($1,'npc.victim',now()+make_interval(secs=>$2))
    ON CONFLICT(character_id,action_key) DO UPDATE SET available_at=EXCLUDED.available_at`,[v.id,w.config.npcVictimCooldownSeconds]);
}

// Each city cycle can advance one autonomous resident. Persistent wallet, XP,
// and organization membership are the NPC's goals; no ephemeral random rank.
export function npcGoal(role:string, level:number, cash:number, crew:boolean, creationCost:number){
  if(role==='criminal'||role==='kingpin'||role==='boss')return crew?'recruit':level>=3&&cash>=creationCost?'found':'build';
  return role==='police'?'patrol':'career';
}
async function advanceResident(w:World, residents:Resident[], activeIds:string[]){
  if(w.rng()>=.55)return;
  const npcs=residents.filter(r=>r.is_npc);
  const npc=weightedTarget(w.rng,npcs,r=>r.npc_role==='kingpin'?4:r.npc_role==='criminal'?3:1);if(!npc)return;
  const role=npc.npc_role??'resident';
  // Trust is directional. Either side can veto friendly contact.
  const ties=await all(w.db,`SELECT CASE WHEN npc_character_id=$1 THEN other_character_id ELSE npc_character_id END AS contact,
    min(affinity) AS trust FROM npc_relationships WHERE npc_character_id=$1 OR other_character_id=$1 GROUP BY 1`,[npc.id]);
  const trust=new Map(ties.map(t=>[t.contact,Number(t.trust)]));
  const score=(id:string)=>trust.get(id)??0;
  const friendly=(id:string)=>relationship(score(id))!=='enemy';
  const preference=(id:string)=>relationship(score(id))==='friend'?3:score(id)>0?2:1;
  const locals=npcs.filter(n=>n.id!==npc.id&&n.district_id===npc.district_id&&friendly(n.id));
  const friend=locals.length?weightedTarget(w.rng,locals,n=>preference(n.id)):undefined;
  if(friend&&w.rng()<.4){await remember(w,npc.id,friend.id,'talk');await remember(w,friend.id,npc.id,'talk');}
  if(w.rng()<.15&&role!=='police')await learn({...w,character:npc},'conditioning',w.config.gymSkillXp);
  if(role!=='police'&&role!=='criminal'&&role!=='boss'&&role!=='kingpin'){
    let job=await one(w.db,"SELECT j.job_key FROM employment_records e JOIN job_definitions j ON j.id=e.job_id WHERE e.character_id=$1 AND e.status='active'",[npc.id]);
    if(w.rng()<.35)job=(await progressCareer(w,npc))??job;
    if(!job&&w.rng()<.6){
      const choices=await all(w.db,"SELECT id,job_key,title FROM job_definitions WHERE world_id=$1 AND active AND min_level<=$2 AND career_type NOT IN ('police','dealer') ORDER BY id",[npc.world_id,npc.level]);
      const next=pick(w,choices);if(next){await w.db.query('INSERT INTO employment_records(character_id,job_id) VALUES($1,$2)',[npc.id,next.id]);job=next;await emit(w,npc,'npc.career', '💼 '+npc.name+' became '+next.title,'public');}
    }
    if(job)await learn({...w,character:npc},careerSkill(job.job_key),Math.max(1,Math.floor(w.config.careerSkillXp/2)));
    if(job?.job_key==='politician'&&npc.level>=2&&w.rng()<.35){
      const r=await w.db.query("INSERT INTO city_election_candidates(city_id,round_start,character_id) VALUES($1,date_bin('7 days',now(),TIMESTAMPTZ '2000-01-03 00:00:00+00'),$2) ON CONFLICT DO NOTHING",[npc.city_id,npc.id]);
      if(r.rowCount)await emit(w,npc,'city.election.campaign','🗳️ '+npc.name+' joined the city election','public');
    }
  }
  const team=await one(w.db,`SELECT o.id,o.name,r.role_key AS role FROM organization_members m
    JOIN organizations o ON o.id=m.organization_id JOIN organization_roles r ON r.id=m.role_id
    WHERE m.character_id=$1 AND m.status='active' AND o.status='active' LIMIT 1`,[npc.id]);
  const cash=await npcPocket(w,npc);
  const goal=npc.recovering?'build':npcGoal(role,npc.level,cash,!!team,w.config.crewCreateCost);
  if(goal==='found'){
    // NPC names are replicated across cities; avoid collisions without resetting crews.
    const base=npc.name.replace(/[^a-z0-9 ]/gi,'').split(' ').filter(Boolean).at(-1)||'Street';
    const initial=base+' Crew';
    const taken=await one(w.db,'SELECT 1 FROM organizations WHERE world_id=$1 AND lower(name)=lower($2)',[npc.world_id,initial]);
    const name=taken?base+' Crew '+npc.city_id.slice(0,6):initial;
    const org=await one(w.db,`INSERT INTO organizations(world_id,city_id,name,organization_type,founder_character_id)
      VALUES ($1,$2,$3,'crew',$4) ON CONFLICT(world_id,name) DO NOTHING RETURNING id`,[npc.world_id,npc.city_id,name,npc.id]);
    if(!org)return;
    await w.db.query(`INSERT INTO organization_roles(organization_id,role_key,permissions)
      VALUES ($1,'leader','{invite,kick,withdraw}'),($1,'member','{}')`,[org.id]);
    await w.db.query(`INSERT INTO organization_members(organization_id,character_id,role_id)
      SELECT $1,$2,id FROM organization_roles WHERE organization_id=$1 AND role_key='leader'`,[org.id,npc.id]);
    await transfer(w,npc.world_id,'npc.crew.create',wallet(npc.id),system('fees'),w.config.crewCreateCost);
    await grantXp(w,npc.id,30,2);
    await emit(w,npc,'npc.crew.founded',`🏴 ${npc.name} founded ${name} and is recruiting.`,'public');return;
  }
  if(goal==='recruit'&&team?.role==='leader'){
    await w.db.query("UPDATE organization_members SET status='removed' WHERE organization_id=$1 AND status='invited' AND joined_at<now()-interval '20 minutes'",[team.id]);
    const count=await one(w.db,`SELECT count(*)::int AS n FROM organization_members WHERE organization_id=$1 AND status IN ('active','invited')`,[team.id]);
    if(count.n>=2&&w.rng()<.2){
      const claim=await w.db.query(`INSERT INTO district_territories(district_id,organization_id) SELECT $1,$2 WHERE EXISTS(SELECT 1 FROM organization_members m JOIN characters c ON c.id=m.character_id
        WHERE m.organization_id=$2 AND m.status='active' AND m.character_id<>$3 AND c.status='active' AND c.district_id=$1) ON CONFLICT DO NOTHING`,[npc.district_id,team.id,npc.id]);
      if(claim.rowCount){await emit(w,npc,'npc.crew.territory',`🏴 ${team.name} established a district territory.`,'public');return;}
    }
    if(count.n>=6)return;
    const candidates=await all(w.db,`SELECT c.*,a.is_npc FROM characters c JOIN player_accounts a ON a.id=c.account_id
      WHERE c.city_id=$1 AND c.district_id=$2 AND c.status='active' AND a.status='active' AND c.id<>$3
      AND ( (a.is_npc AND c.npc_role='criminal') OR (NOT a.is_npc AND c.id=ANY($4::uuid[])) )
      AND NOT EXISTS(SELECT 1 FROM npc_relationships r WHERE r.npc_character_id=$3 AND r.other_character_id=c.id AND r.affinity<=-20)
      AND NOT EXISTS(SELECT 1 FROM organization_members m WHERE m.character_id=c.id AND (m.status IN ('active','invited') OR m.organization_id=$5))
      AND NOT EXISTS(SELECT 1 FROM police_officers o WHERE o.character_id=c.id AND o.status='active')
      ORDER BY EXISTS(SELECT 1 FROM employment_records e JOIN job_definitions j ON j.id=e.job_id WHERE e.character_id=c.id AND e.status='active' AND j.job_key='dealer') DESC,c.id LIMIT 20`,[npc.city_id,npc.district_id,npc.id,activeIds,team.id]);
    const target=weightedTarget(w.rng,candidates.filter(r=>friendly(r.id)),(r:any)=>preference(r.id)*(r.npc_role==='criminal'?3:1));if(!target)return;
    const joined=target.is_npc?'active':'invited';
    const result=await w.db.query(`INSERT INTO organization_members(organization_id,character_id,role_id,status)
      SELECT $1,$2,id,$3::text FROM organization_roles WHERE organization_id=$1 AND role_key='member' ON CONFLICT DO NOTHING`,[team.id,target.id,joined]);
    if(!result.rowCount)return;
    if(target.is_npc){await remember(w,npc.id,target.id,'crew');await remember(w,target.id,npc.id,'crew');}
    if(target.is_npc)await emit(w,npc,'npc.crew.recruited',`🤝 ${target.name} joined ${team.name}.`,'public');
    else {
      await emit(w,target,'organization.invited',`✉️ ${npc.name} invites you to ${team.name}. [[crew]] join ${team.name}`);
      await emit(w,npc,'npc.crew.recruiting',`🏴 ${npc.name} invited ${target.name} to ${team.name}. [[crew]] join ${team.name}`,'public');
    }
    return;
  }
  // Build savings and reputation gradually; routine work doesn't spam news.
  if(cash<Math.max(1000,w.config.crewCreateCost+100))
    await transfer(w,npc.world_id,'npc.earnings',system('npc_work'),wallet(npc.id),role==='criminal'?between(w.rng,24,42):between(w.rng,12,28));
  if(npc.experience<100000)await grantXp(w,npc.id,role==='criminal'?12:8,1);
}

export async function simulateCity(w:World,worldId:string,scope:NpcScope={}) {
  if(scope.simulateNpc===false)return;
  // One encounter cycle per active city even if a second tick starts or a room registers.
  const cities=await all(w.db,`SELECT id FROM cities WHERE world_id=$1 AND (npc_next_at IS NULL OR npc_next_at<=now())
    AND ($2::uuid[] IS NULL OR id=ANY($2)) ORDER BY id`,[worldId,scope.activeCityIds??null]);
  for(const city of cities){
    await w.db.query('UPDATE cities SET npc_next_at=now()+make_interval(secs=>$2) WHERE id=$1',[city.id,Math.max(1,w.config.npcCycleSeconds)]);
    const residents:Resident[]=await all(w.db,`SELECT c.*,a.is_npc,d.security_rating,${recoveringSql} AS recovering FROM characters c JOIN player_accounts a ON a.id=c.account_id
      JOIN districts d ON d.id=c.district_id WHERE c.world_id=$1 AND c.city_id=$2 AND c.status='active' AND a.status='active'
      ORDER BY c.id`,[worldId,city.id]);
    const crooks=residents.filter(c=>c.is_npc&&!c.recovering&&c.npc_role==='criminal');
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
    await protectBusinesses(w,city.id);
    const reprisal=await retaliate(w,city.id,[...eligibleIds])||await crewRetaliation(w,city.id,[...eligibleIds]);
    const crook=reprisal?undefined:pick(w,crooks);
    if(crook && w.rng()<w.config.npcCrimeChance){
      const open=await one(w.db,`SELECT count(*) AS n FROM police_case_suspects s JOIN police_cases k ON k.id=s.case_id
        WHERE s.character_id=$1 AND k.status IN ('open','active')`,[crook.id]);
      if(open.n<2){
        // Prefer NPC-on-NPC encounters; only a recently active, unprotected
        // player can be targeted. Movement is within this fictional city.
        const allies=new Set((await all(w.db,"SELECT m2.character_id FROM organization_members m JOIN organization_members m2 ON m2.organization_id=m.organization_id AND m2.status='active' WHERE m.character_id=$1 AND m.status='active'",[crook.id])).map(r=>r.character_id));
        const relations=await all(w.db,'SELECT other_character_id,affinity FROM npc_relationships WHERE npc_character_id=$1',[crook.id]);
        const attitudes=new Map(relations.map(r=>[r.other_character_id,Number(r.affinity)]));
        const weight=(h:Resident)=>targetWeight(attitudes.get(h.id)??0,h.district_id===crook.district_id,h.security_rating);
        const npcVictims=residents.filter(c=>weight(c)>0&&c.is_npc&&!allies.has(c.id)&&c.id!==crook.id&&c.npc_role!=='criminal'&&c.npc_role!=='kingpin'&&c.npc_role!=='police');
        const humans=residents.filter(c=>eligibleIds.has(c.id)&&weight(c)>0&&!allies.has(c.id));
        const balances=humans.length&&w.config.npcPlayerTargetChance>0 ? await all(w.db,`SELECT l.character_id,COALESCE(SUM(e.amount_minor),0)::bigint AS cash
          FROM ledger_accounts l LEFT JOIN transaction_entries e ON e.ledger_account_id=l.id
          WHERE l.world_id=$1 AND l.account_kind='wallet' AND l.character_id=ANY($2::uuid[])
          GROUP BY l.character_id`,[worldId,humans.map(h=>h.id)]) : [];
        const carried=new Map(balances.map(row=>[row.character_id,Number(row.cash)]));
        const risk=(h:Resident)=>cashRisk(carried.get(h.id)??0);
        const chance=playerTargetChance(w.config.npcPlayerTargetChance,Math.max(1,...humans.map(risk)));
        const victim=w.rng()<chance&&humans.length ? weightedTarget(w.rng,humans,h=>risk(h)*weight(h)) : weightedTarget(w.rng,npcVictims,weight);
        if(victim){
          const moved={...crook,district_id:victim.district_id};
          await w.db.query('UPDATE characters SET district_id=$2 WHERE id=$1',[crook.id,victim.district_id]);
          crook.district_id=victim.district_id;
          crook.security_rating=victim.security_rating;
          const attack=(await equippedGear(w,crook.id)).attack;
          const defence=(await equippedGear(w,victim.id)).defence;
          const hit=w.rng()<encounterChance(victim.security_rating,attack,defence);
          // One rescue roll per incident regardless of how many friends are nearby.
          const witness=hit&&!victim.is_npc&&w.rng()<w.config.npcFriendWarningChance?
            await one(w.db,`SELECT c.name FROM npc_relationships r JOIN characters c ON c.id=r.npc_character_id
              JOIN player_accounts a ON a.id=c.account_id
              WHERE r.other_character_id=$1 AND r.affinity>=25 AND c.district_id=$2
              AND c.id<>$3 AND c.id<>ALL($4::uuid[]) AND c.status='active' AND a.is_npc AND a.status='active'
              ORDER BY r.affinity DESC,c.id LIMIT 1`,[victim.id,victim.district_id,crook.id,[...allies]]):null;
          const success=hit&&!witness;
          let loss=0;
          if(success && victim.is_npc){
            // NPC virtual pocket money is funded once on first robbery. Subsequent
            // encounters transfer only its existing wallet balance.
            loss=Math.min(await npcPocket(w,victim),20);
          }else if(success){
            loss=npcLoot(await balance(w,worldId,wallet(victim.id)),w.config.npcLossCap,w.config.npcLossPercent);
          }
          if(loss)await transfer(w,worldId,'npc.robbery',wallet(victim.id),wallet(crook.id),loss);
          await spendEnergy(w,crook.id);await spendEnergy(w,victim.id);
          const valuable=success?(await mugValuable(w,victim.id,crook.id))?.name:undefined;
          const won=loss>0||!!valuable;
          // The victim remembers the attack, without making the attacker's own aggression self-reinforcing.
          if(victim.is_npc)await remember(w,victim.id,crook.id,'robbery');
          if(won)await grantXp(w,crook.id,12,1);
          await recordCrime(w,moved,'theft',won?'success':'failed',won?18:10,true,victim.id);
          await emit(w,moved,'npc.crime',`📰 ${crook.name} ${won?'robbed':'tried to rob'} ${victim.name}.`,'public');
          if(!victim.is_npc){
            await victimCooldown(w,victim); // even an attempt gets a respite
            await emit(w,victim,'crime.mugged',witness?`🛡️ ${witness.name} warned you about ${crook.name}. You escaped with all your belongings.`:won?`🚨 ${crook.name} robbed you of ${loss} credits${valuable?' and '+valuable:''}. Bank and home vault untouched.`:`🚨 ${crook.name} tried to rob you. You got away.`);
          }
        }
      }
    }
    if(residents.some(r=>r.is_npc)){
      await advanceResident(w,residents,activeIds);
      if(w.config.npcEconomyEnabled)await advanceNpcEconomy(w,city.id,residents.filter(r=>r.is_npc));
    }
    // NPC police work real city cases. At most one patrol intervention per cycle.
    // Heavily wanted active players can be arrested on patrol, but offline users
    // and hosts are excluded. NPC criminals remain eligible while jailed NPCs do not.
    const officers=await all(w.db,`SELECT o.id,c.id AS character_id,c.name,c.district_id FROM police_officers o JOIN characters c ON c.id=o.character_id
      JOIN player_accounts a ON a.id=c.account_id JOIN police_departments d ON d.id=o.department_id
      WHERE d.city_id=$1 AND c.city_id=$1 AND c.status='active' AND a.is_npc AND c.npc_role='police' AND a.status='active' AND o.status='active'
      ORDER BY c.id`,[city.id]);
    if(!officers.length)continue;
    const districts=await all(w.db,'SELECT id,slug FROM districts WHERE city_id=$1 ORDER BY id',[city.id]);
    const station=districts.find(d=>d.slug===w.config.policeStationDistrict)??districts[0];
    const patrol=pick(w,officers);
    // One mobile unit follows a lead. Respect the same grace period and
    // online-player scope as the investigation below.
    const lead=await one(w.db,`SELECT c.district_id AS id FROM police_cases pc
      JOIN police_case_suspects s ON s.case_id=pc.id JOIN characters c ON c.id=s.character_id
      JOIN player_accounts a ON a.id=c.account_id LEFT JOIN wanted_status ws ON ws.character_id=c.id
      WHERE pc.city_id=$1 AND c.city_id=pc.city_id AND pc.status IN ('open','active')
      AND pc.opened_at<=now()-interval '60 seconds' AND s.status<>'cleared'
      AND c.status='active' AND a.status='active'
      AND ((a.is_npc AND c.npc_role IN ('criminal','kingpin','boss')) OR (NOT a.is_npc AND c.id=ANY($2::uuid[])))
      ORDER BY (COALESCE(ws.wanted_stars,0)>=3) DESC,s.suspicion_score DESC,pc.opened_at DESC,c.id LIMIT 1`,[city.id,activeIds]);
    for(const o of officers){
      const destination=o===patrol?(lead??pick(w,districts)):station;
      if(destination&&destination.id!==o.district_id){
        await w.db.query('UPDATE characters SET district_id=$2 WHERE id=$1',[o.character_id,destination.id]);
        o.district_id=destination.id;
      }
    }
    if(w.rng()>=w.config.npcArrestChance)continue;
    const suspects=await all(w.db,`SELECT c.*,a.is_npc,COALESCE(ws.wanted_stars,0) AS wanted,k.case_id,k.suspicion_score
      FROM characters c JOIN player_accounts a ON a.id=c.account_id
      LEFT JOIN wanted_status ws ON ws.character_id=c.id
      LEFT JOIN LATERAL (SELECT s.case_id,s.suspicion_score FROM police_case_suspects s JOIN police_cases pc ON pc.id=s.case_id
        WHERE s.character_id=c.id AND pc.city_id=c.city_id AND pc.status IN ('open','active') AND s.status<>'cleared' AND pc.opened_at<=now()-interval '60 seconds'
        ORDER BY s.suspicion_score DESC,s.case_id LIMIT 1) k ON true
      WHERE c.world_id=$1 AND c.city_id=$2 AND c.status='active' AND a.status='active'
      AND ( (a.is_npc AND c.npc_role IN ('criminal','kingpin','boss')) OR (NOT a.is_npc AND c.id=ANY($3::uuid[])) )
      AND c.district_id=ANY($4::uuid[]) AND k.case_id IS NOT NULL
      ORDER BY (COALESCE(ws.wanted_stars,0)>=3) DESC,a.is_npc DESC,k.suspicion_score DESC NULLS LAST,c.id LIMIT 1`,
      [worldId,city.id,activeIds,officers.map(o=>o.district_id)]);
    const suspect=suspects[0];
    if(!suspect)continue;
    const officer=pick(w,officers.filter(o=>o.district_id===suspect.district_id));
    if(!officer)continue;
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
