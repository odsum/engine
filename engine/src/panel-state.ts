// Private, read-only UI snapshot. It does not execute commands or consume their
// rate limit. The engine handlers are still the authority for every action.
import {hasVehicle} from './handlers/vehicles.ts';
import {career} from './handlers/power.ts';
import { all,one,type Ctx } from './core.ts';
import {list as estateList,homeStatus} from './handlers/estate.ts';
import { profile,inventory,look,shop } from './handlers/city.ts';
import {list as marketList} from './handlers/trade.ts';
import { COMMANDS } from './commands.ts';
import { DEFAULTS,requiredXp } from './config.ts';
import { licensed,holdsContraband,carriedSubstances,effect } from './gear.ts';
import type { Db } from './db.ts';
import type pg from 'pg';
// Joining belongs to the text adapter, before the character exists.
export const commandDirectory=()=>[
  {name:'player.join',aliases:['join'],description:'Enter the city using your username',type:'mutation',parameters:{},allowedStates:[]},
  ...COMMANDS.map(({name,aliases,description,type,parameters,allowedStates})=>({name,aliases,description,type,parameters,allowedStates}))
];
export async function panelState(db:Db,worldId:string,cityId:string,provider:string,user:string){
  const c=await one(db,`SELECT c.*,COALESCE(c.session_nick,c.name) AS name,w.config,d.slug AS district_slug FROM characters c
    JOIN worlds w ON w.id=c.world_id JOIN districts d ON d.id=c.district_id
    JOIN player_accounts a ON a.id=c.account_id JOIN platform_identities p ON p.account_id=a.id
    WHERE c.world_id=$1 AND c.city_id=$2 AND p.provider=$3 AND p.provider_user_id=$4 AND NOT a.is_npc AND a.status='active' AND c.status<>'deleted'`,[worldId,cityId,provider,user]);
  if(!c)return {joined:false};
  const config={...DEFAULTS,...c.config};
  const ctx:Ctx={db,character:c,config,rng:Math.random,requestId:''};
  const p=await profile(ctx);
  const held=await inventory(ctx);
  const facts=await one(db,`SELECT
    (SELECT j.job_key FROM employment_records e JOIN job_definitions j ON j.id=e.job_id WHERE e.character_id=$1 AND e.status='active' LIMIT 1) AS "jobKey",
    (SELECT j.career_type FROM employment_records e JOIN job_definitions j ON j.id=e.job_id WHERE e.character_id=$1 AND e.status='active' LIMIT 1) AS career,
    EXISTS(SELECT 1 FROM police_officers WHERE character_id=$1 AND status='active') AS officer,
    EXISTS(SELECT 1 FROM bank_locations b JOIN businesses s ON s.id=b.business_id WHERE b.city_id=$2 AND b.active AND s.district_id=$3) AS "atBank",
    EXISTS(SELECT 1 FROM businesses WHERE district_id=$3 AND business_key='backroom' AND status='open') AS "atGrow",
    (SELECT count(*)::int FROM hustle_missions WHERE assigned_character_id=$1 AND status IN ('accepted','in_progress') AND deadline_at>now()) AS "activeMissions",
    (SELECT count(*)::int FROM grow_plots WHERE character_id=$1) AS "plots",
    (SELECT r.leader_character_id=$1 FROM bank_robberies r WHERE r.city_id=$2 AND r.status='started' AND r.started_at>now()-interval '5 minutes' LIMIT 1) AS "heistLeader",
    EXISTS(SELECT 1 FROM bank_robberies r JOIN bank_robbery_participants b ON b.robbery_id=r.id WHERE r.city_id=$2 AND r.status='started' AND r.started_at>now()-interval '5 minutes' AND b.character_id=$1) AS "heistJoined"`,[c.id,cityId,c.district_id]);
  const cds=await all(db,`SELECT action_key,ceil(extract(epoch FROM available_at-clock_timestamp()))::int AS seconds FROM cooldowns WHERE character_id=$1 AND available_at>clock_timestamp()`,[c.id]);
  const local=await look(ctx);
  const people=local.people.map((p:any)=>({name:p.name,username:p.username??undefined,npc:p.is_npc===true,self:p.self===true,hasHome:p.npc_home===true,level:p.level,job:p.title??undefined,role:p.npc_role??undefined,artKey:p.npc_art_key??undefined,ambition:p.ambition,relationship:p.relationship}));
  return {joined:true,career:await career(ctx),profile:p,people,estate:await estateList(ctx),home:await homeStatus(ctx),market:await marketList(ctx),availability:{...facts,hasVehicle:await hasVehicle(ctx,c.id),district:c.district_slug,inventory:held.items,goods:(await shop(ctx)).goods,
    cooldowns:Object.fromEntries(cds.map(r=>[r.action_key,r.seconds])),licence:await licensed(ctx,c.id),contraband:await holdsContraband(ctx,c.id),carried:await carriedSubstances(ctx,c.id),effect:await effect(ctx,c.id)??null,
    rules:{gymCost:config.gymCost,substancesEnabled:config.substancesEnabled,carryLimit:config.carryLimit,licenceCost:config.licenceCost,academyDistrict:config.academyDistrict,trainingCost:config.trainingCost,maxActiveMissions:config.maxActiveMissions,crewCreateCost:config.crewCreateCost,homeRaidMinLevel:config.homeRaidMinLevel}}};
}
export async function roomLevels(db:pg.Pool,worldId:string,cityId:string,provider:string,users:string[]){
  if(!users.length)return [];
  const {rows}=await db.query(`SELECT p.provider_user_id AS username,COALESCE(c.session_nick,c.name) AS name,c.level,LEAST(120,GREATEST(0,round(effective_health(c.health,c.max_health,e.energy_peak,e.energy_started_at,e.ends_at)*100.0/c.max_health)))::int AS health,
    effective_health(c.health,c.max_health,e.energy_peak,e.energy_started_at,e.ends_at) AS health_value,c.max_health,c.experience,w.config->>'baseXp' AS base_xp,w.config->>'growthFactor' AS growth_factor,
    jsonb_build_object('slug',d.slug,'name',d.name) AS district,c.status FROM characters c JOIN worlds w ON w.id=c.world_id
    LEFT JOIN active_effects e ON e.character_id=c.id
    JOIN districts d ON d.id=c.district_id AND d.city_id=c.city_id
    JOIN player_accounts a ON a.id=c.account_id JOIN platform_identities p ON p.account_id=a.id
    WHERE c.world_id=$1 AND c.city_id=$2 AND p.provider=$3 AND p.provider_user_id=ANY($4::text[])
    AND NOT a.is_npc AND a.status='active' AND c.status IN ('active','jailed','hospitalized') ORDER BY p.provider_user_id`,[worldId,cityId,provider,users]);
  // Use the same XP threshold as the character profile. Do not return raw
  // experience or world configuration through the public camera feed.
  return rows.map(({username,name,level,health,district,status,experience,base_xp,growth_factor,health_value,max_health})=>{
    const base=Number(base_xp??DEFAULTS.baseXp),growth=Number(growth_factor??DEFAULTS.growthFactor);
    const next=requiredXp(level,{...DEFAULTS,
      baseXp:Number.isFinite(base)?base:DEFAULTS.baseXp,
      growthFactor:Number.isFinite(growth)?growth:DEFAULTS.growthFactor});
    const percent=Math.round(Number(experience)*100/Math.max(1,next));
    const xp=Number.isFinite(percent)?Math.max(0,Math.min(100,percent)):0;
    return {username,name,level,health,xp,experience:Number(experience),nextLevelAt:next,healthValue:Number(health_value),maxHealth:Number(max_health),district,status};
  });
}
