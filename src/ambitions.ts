import {one,emit,type World,type Character} from './core.ts';

// Use the permanent resident identity, never the display name or a new tick roll.
type Identity={id:string,npc_role?:string,npc_art_key?:string};
const careers=['entrepreneur','producer','developer','politician','medic','mechanic'] as const;
export function careerGoal(n:Identity){
  if(n.npc_art_key==='elias-park')return 'politician';
  if(n.npc_art_key==='sal-the-clerk')return 'entrepreneur';
  if(n.npc_art_key==='dee-the-mule')return 'mechanic';
  return careers[parseInt(n.id.replaceAll('-','').slice(-6),16)%careers.length]??'producer';
}
const plans={
  entrepreneur:['Become a manager','Build a property portfolio'],
  producer:['Become a producer','Grow a creative career'],
  developer:['Get into software','Build technical skills'],
  politician:['Enter politics','Run for mayor'],
  medic:['Train as a medic','Build a medical career'],
  mechanic:['Become a mechanic','Master the workshop']
};

export const recoveringSql=`EXISTS(SELECT 1 FROM jail_records jr WHERE jr.character_id=c.id
  AND jr.status='released' AND jr.court_phase<>'dismissed' AND jr.released_at>now()-interval '5 minutes')`;
export const crewSql=`(SELECT o.name FROM organization_members m JOIN organizations o ON o.id=m.organization_id
  WHERE m.character_id=c.id AND o.city_id=c.city_id AND m.status='active' AND o.status='active' LIMIT 1)`;
export function ambition(n:Identity & {recovering?:boolean,crew?:string,job_key?:string}){
  if(n.recovering)return 'Rebuild savings after jail';
  if(n.npc_role==='police')return 'Investigate open cases';
  if(n.npc_role==='criminal'||n.npc_role==='boss'||n.npc_role==='kingpin'){
    return n.crew?'Expand '+n.crew:'Start a crew';
  }
  const goal=careerGoal(n);
  return plans[goal][n.job_key===goal?1:0];
}

// A single eligible step, keeping the old employment record for history.
export async function progressCareer(w:World,n:Character & Identity){
  const goal=careerGoal(n);
  const next=await one(w.db,`SELECT j.id,j.job_key,j.title,e.id AS previous FROM job_definitions j
    LEFT JOIN employment_records e ON e.character_id=$1 AND e.status='active'
    LEFT JOIN job_definitions old ON old.id=e.job_id
    WHERE j.world_id=$2 AND j.active AND j.min_level<=$3 AND j.job_key=$4
    AND j.career_type NOT IN ('dealer','police') AND (e.id IS NULL OR
      (old.job_key<>j.job_key AND old.career_type NOT IN ('dealer','police')
       AND old.base_pay_minor<=j.base_pay_minor AND e.started_at<=now()-interval '10 minutes'))
    LIMIT 1`,[n.id,n.world_id,n.level,goal]);
  if(!next)return;
  if(next.previous)await w.db.query("UPDATE employment_records SET status='ended',ended_at=now() WHERE id=$1",[next.previous]);
  await w.db.query('INSERT INTO employment_records(character_id,job_id) VALUES($1,$2)',[n.id,next.id]);
  await emit(w,n,'npc.career','💼 '+n.name+' became '+next.title+'.','public');
  return next;
}

// Only the detained NPC founder's current district can change hands.
export async function loseUnguardedTurf(w:World,n:Character){
  const lost=await one(w.db,`DELETE FROM district_territories t USING organizations o,districts d
    WHERE t.organization_id=o.id AND t.district_id=d.id AND d.id=$1 AND o.city_id=d.city_id
      AND o.founder_character_id=$2 AND o.status='active'
      AND EXISTS(SELECT 1 FROM characters f JOIN player_accounts a ON a.id=f.account_id WHERE f.id=$2 AND a.is_npc AND f.status='jailed')
      AND NOT EXISTS(SELECT 1 FROM organization_members m JOIN characters c ON c.id=m.character_id
        JOIN player_accounts a ON a.id=c.account_id WHERE m.organization_id=o.id AND m.status='active'
        AND c.id<>$2 AND c.status='active' AND a.status='active' AND c.district_id=d.id)
    RETURNING o.id,o.name,d.name AS district`,[n.district_id,n.id]);
  if(lost){
    await w.db.query('DELETE FROM territory_sales WHERE district_id=$1 AND organization_id=$2',[n.district_id,lost.id]);
    await emit(w,n,'npc.crew.territory','🏴 '+lost.name+' lost control of '+lost.district+' after the arrest of '+n.name+'.','public');
  }
}
