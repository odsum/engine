import {recoveringSql} from './ambitions.ts';
import {one,all,emit,between,balance,transfer,wallet,type Ctx,type World} from './core.ts';
import {remember} from './relationships.ts';
import {recordCrime} from './handlers/crime.ts';
const crew=(w:World,id:string)=>one(w.db,`SELECT o.id,o.name,o.founder_character_id FROM organizations o JOIN organization_members m ON m.organization_id=o.id WHERE m.character_id=$1 AND m.status='active' AND o.status='active' AND o.organization_type='crew'`,[id]);
async function feud(ctx:Ctx,org:any){
 const c=ctx.character,own=await crew(ctx,c.id);if(!org||own?.id===org.id)return;
 const r=await ctx.db.query(`INSERT INTO crew_feuds(organization_id,target_id,district_id,expires_at,next_at) VALUES($1,$2,$3,now()+make_interval(secs=>$4::int),now()+interval '90 seconds') ON CONFLICT(organization_id,target_id,district_id) DO UPDATE SET expires_at=EXCLUDED.expires_at,attempts=0,next_at=EXCLUDED.next_at WHERE crew_feuds.expires_at<=now()`,[org.id,c.id,c.district_id,ctx.config.crewFeudSeconds]);
 if(r.rowCount)await emit(ctx,c,'npc.protection.warning',`⚠️ ${org.name} considers you a rival in this district.`);
}
export async function crewConflict(ctx:Ctx,target:string){await feud(ctx,await crew(ctx,target));}
export async function territorySale(ctx:Ctx){
 const c=ctx.character,own=await crew(ctx,c.id);
 const held=await one(ctx.db,'SELECT o.id,o.name FROM district_territories t JOIN organizations o ON o.id=t.organization_id WHERE t.district_id=$1 AND o.status=\'active\'',[c.district_id]);
 if(held){await feud(ctx,held);return;}
 if(!own||!await one(ctx.db,"SELECT 1 FROM employment_records e JOIN job_definitions j ON j.id=e.job_id WHERE e.character_id=$1 AND e.status='active' AND j.job_key='dealer'",[c.id]))return;
 const sold=await one(ctx.db,'INSERT INTO territory_sales(district_id,organization_id,deals) VALUES($1,$2,1) ON CONFLICT(district_id,organization_id) DO UPDATE SET deals=territory_sales.deals+1 RETURNING deals',[c.district_id,own.id]);
 if(sold.deals>=ctx.config.dealerTerritoryDeals){const r=await ctx.db.query('INSERT INTO district_territories VALUES($1,$2) ON CONFLICT DO NOTHING',[c.district_id,own.id]);if(r.rowCount)await emit(ctx,c,'npc.crew.territory',`🏴 ${own.name} established a district territory.`,'public');}
}
export async function crewRetaliation(w:World,city:string,eligible:string[]){
 if(!eligible.length)return false;
 const f=await one(w.db,`SELECT f.*,t.world_id,t.name,t.level FROM crew_feuds f JOIN characters t ON t.id=f.target_id AND t.district_id=f.district_id JOIN organizations o ON o.id=f.organization_id AND o.status='active' WHERE t.city_id=$1 AND t.id=ANY($2::uuid[]) AND t.status='active' AND f.expires_at>now() AND f.next_at<=now() AND f.attempts<2 AND EXISTS(SELECT 1 FROM organization_members m JOIN characters c ON c.id=m.character_id JOIN player_accounts a ON a.id=c.account_id WHERE m.organization_id=f.organization_id AND m.status='active' AND c.district_id=f.district_id AND c.status='active' AND a.is_npc AND a.status='active') ORDER BY f.next_at LIMIT 1`,[city,eligible]);
 if(!f)return false;
 const actors=await all(w.db,`SELECT c.* FROM organization_members m JOIN characters c ON c.id=m.character_id JOIN player_accounts a ON a.id=c.account_id WHERE m.organization_id=$1 AND m.status='active' AND c.district_id=$2 AND c.status='active' AND a.is_npc AND a.status='active' AND NOT ${recoveringSql} ORDER BY c.id`,[f.organization_id,f.district_id]);
 const actor=actors[between(w.rng,0,actors.length-1)];if(!actor)return false;
 const won=w.rng()<.45,loss=won?Math.min(w.config.npcLossCap,Math.floor(await balance(w,f.world_id,wallet(f.target_id))*w.config.npcLossPercent/100)):0;
 if(loss)await transfer(w,f.world_id,'crew.feud',wallet(f.target_id),wallet(actor.id),loss);
 await w.db.query('UPDATE crew_feuds SET attempts=attempts+1,next_at=now()+make_interval(secs=>$4::int) WHERE organization_id=$1 AND target_id=$2 AND district_id=$3',[f.organization_id,f.target_id,f.district_id,w.config.npcVictimCooldownSeconds]);
 await w.db.query("INSERT INTO cooldowns(character_id,action_key,available_at) VALUES($1,'npc.victim',now()+make_interval(secs=>$2::int)) ON CONFLICT(character_id,action_key) DO UPDATE SET available_at=EXCLUDED.available_at",[f.target_id,w.config.npcVictimCooldownSeconds]);
 await remember(w,actor.id,f.target_id,'fight');await recordCrime(w,actor,'fight',won?'success':'failed',12,true,f.target_id);
 await emit(w,{id:f.target_id,world_id:f.world_id,city_id:city},'npc.protection.retaliation',`⚠️ ${actor.name} confronted you over crew territory.${loss?' Lost '+loss+' credits.':' You got away.'}`);return true;
}
