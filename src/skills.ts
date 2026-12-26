// Persistent, game-only skill tracks. These are virtual experience points and game balance.
import { one, all, type Ctx } from './core.ts';
export type SkillKey = 'growing'|'street_trade'|'creative'|'communication'|'technology'|'hospitality'|'healthcare'|'logistics'|'service'|'mechanical'|'education'|'policing'|'civic'|'commerce'|'streetwise'|'conditioning';
const thresholds=[0,30,90,180,300];
const titles:Record<SkillKey,string>={growing:'Growing',street_trade:'Street Trade',creative:'Creative Arts',communication:'Communication',technology:'Technology',hospitality:'Hospitality',healthcare:'Healthcare',logistics:'Logistics',service:'Customer Service',mechanical:'Mechanics',education:'Education',policing:'Policing',civic:'Civic Leadership',commerce:'Business Management',streetwise:'Streetwise',conditioning:'Conditioning'};
export function skillProgress(key:string,xp:number,name?:string){
  const level=thresholds.filter(n=>xp>=n).length;
  return {key,name:name??titles[key as SkillKey]??key,xp,level,nextAt:thresholds[level]??null};
}
export const growCapacity=(level:number)=>Math.min(5,Math.max(1,level));
export const growYield=(level:number)=>2+Math.floor((Math.min(5,Math.max(1,level))-1)/2);
export const tradeBonus=(level:number)=>5*(Math.min(5,Math.max(1,level))-1);
export async function getSkill(ctx:Ctx,key:string){
  const row=await one(ctx.db,'SELECT d.title,COALESCE(s.xp,0) AS xp FROM skill_definitions d LEFT JOIN character_skills s ON s.skill_key=d.skill_key AND s.character_id=$1 WHERE d.world_id=$2 AND d.skill_key=$3',[ctx.character.id,ctx.character.world_id,key]);
  return skillProgress(key,row?.xp??0,row?.title);
}
export async function learn(ctx:Ctx,key:string,amount:number){
  const definition=await one(ctx.db,"SELECT title FROM skill_definitions WHERE world_id=$1 AND skill_key=$2",[ctx.character.world_id,key]);
  if(!definition)throw new Error("Unknown configured skill: "+key);
  const row=await one(ctx.db,`INSERT INTO character_skills(character_id,skill_key,xp) VALUES ($1,$2,$3)
    ON CONFLICT(character_id,skill_key) DO UPDATE SET xp=LEAST(1000000,character_skills.xp+EXCLUDED.xp),updated_at=now()
    RETURNING xp`,[ctx.character.id,key,Math.min(1000000,amount)]);
  return skillProgress(key,row.xp,definition.title);
}
export async function skills(ctx:Ctx){
  const records=await all(ctx.db,'SELECT d.skill_key,d.title,COALESCE(s.xp,0) AS xp FROM skill_definitions d LEFT JOIN character_skills s ON s.skill_key=d.skill_key AND s.character_id=$1 WHERE d.world_id=$2 ORDER BY d.sort_order,d.skill_key',[ctx.character.id,ctx.character.world_id]);
  return {skills:records.map(r=>skillProgress(r.skill_key,r.xp,r.title))};
}

const careerSkills: Record<string,SkillKey> = {
  dj:'creative', designer:'creative', reporter:'communication', developer:'technology', chef:'hospitality', medic:'healthcare',
  courier:'logistics', clerk:'service', mechanic:'mechanical', teacher:'education', police:'policing', politician:'civic', entrepreneur:'commerce', producer:'creative', dealer:'street_trade'
};
export const careerSkill = (job:string): SkillKey => careerSkills[job] ?? 'service';
export const careerBonus = (level:number) => 5*(Math.min(5,Math.max(1,level))-1);
export const conditioningBonus = (level:number) => Math.floor((Math.min(5,Math.max(1,level))-1)/2);
export const isSkill = (key:unknown):key is SkillKey => typeof key==='string' && Object.hasOwn(titles,key);
