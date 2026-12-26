// Persistent, game-only skill tracks. These are virtual experience points and game balance.
import { one, all, type Ctx } from './core.ts';
export type SkillKey = 'growing'|'street_trade'|'creative'|'communication'|'technology'|'hospitality'|'healthcare'|'logistics'|'service'|'mechanical'|'education'|'policing'|'civic'|'commerce'|'streetwise'|'conditioning';
const thresholds=[0,30,90,180,300];
const titles:Record<SkillKey,string>={growing:'Growing',street_trade:'Street Trade',creative:'Creative Arts',communication:'Communication',technology:'Technology',hospitality:'Hospitality',healthcare:'Healthcare',logistics:'Logistics',service:'Customer Service',mechanical:'Mechanics',education:'Education',policing:'Policing',civic:'Civic Leadership',commerce:'Business Management',streetwise:'Streetwise',conditioning:'Conditioning'};
export function skillProgress(key:SkillKey,xp:number){
  const level=thresholds.filter(n=>xp>=n).length;
  return {key,name:titles[key],xp,level,nextAt:thresholds[level]??null};
}
export const growCapacity=(level:number)=>Math.min(5,Math.max(1,level));
export const growYield=(level:number)=>2+Math.floor((Math.min(5,Math.max(1,level))-1)/2);
export const tradeBonus=(level:number)=>5*(Math.min(5,Math.max(1,level))-1);
export async function getSkill(ctx:Ctx,key:SkillKey){
  const row=await one(ctx.db,'SELECT xp FROM character_skills WHERE character_id=$1 AND skill_key=$2',[ctx.character.id,key]);
  return skillProgress(key,row?.xp??0);
}
export async function learn(ctx:Ctx,key:SkillKey,amount:number){
  const row=await one(ctx.db,`INSERT INTO character_skills(character_id,skill_key,xp) VALUES ($1,$2,$3)
    ON CONFLICT(character_id,skill_key) DO UPDATE SET xp=LEAST(1000000,character_skills.xp+EXCLUDED.xp),updated_at=now()
    RETURNING xp`,[ctx.character.id,key,Math.min(1000000,amount)]);
  return skillProgress(key,row.xp);
}
export async function skills(ctx:Ctx){
  const records=await all(ctx.db,'SELECT skill_key,xp FROM character_skills WHERE character_id=$1',[ctx.character.id]);
  const map=new Map(records.map(r=>[r.skill_key,r.xp]));
  return {skills:(Object.keys(titles) as SkillKey[]).map(key=>skillProgress(key,map.get(key)??0))};
}

const careerSkills: Record<string,SkillKey> = {
  dj:'creative', designer:'creative', reporter:'communication', developer:'technology', chef:'hospitality', medic:'healthcare',
  courier:'logistics', clerk:'service', mechanic:'mechanical', teacher:'education', police:'policing', politician:'civic', entrepreneur:'commerce', producer:'creative', dealer:'street_trade'
};
export const careerSkill = (job:string): SkillKey => careerSkills[job] ?? 'service';
export const careerBonus = (level:number) => 5*(Math.min(5,Math.max(1,level))-1);
export const conditioningBonus = (level:number) => Math.floor((Math.min(5,Math.max(1,level))-1)/2);
export const isSkill = (key:unknown):key is SkillKey => typeof key==='string' && Object.hasOwn(titles,key);
