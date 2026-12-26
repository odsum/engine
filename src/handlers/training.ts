// Paid community workshops use the existing skill ladder; no second XP system.
import { GameError } from '../errors.ts';
import { all, one, transfer, wallet, system, type Ctx, type Params } from '../core.ts';
import { getSkill, learn, skillProgress, type SkillKey } from '../skills.ts';

export const COURSES:SkillKey[]=['conditioning','creative','communication','technology','hospitality','healthcare','logistics','service','mechanical','education','civic','commerce'];
const here = async(ctx:Ctx) => !!await one(ctx.db,"SELECT 1 FROM districts WHERE id=$1 AND slug='downtown'",[ctx.character.district_id]);

export async function academy(ctx:Ctx){
  const records=await all(ctx.db,'SELECT skill_key,xp FROM character_skills WHERE character_id=$1',[ctx.character.id]);
  const xp=new Map(records.map(r=>[r.skill_key,Number(r.xp)]));
  return {here:await here(ctx),cost:ctx.config.trainingCost,gain:ctx.config.trainingSkillXp,seconds:ctx.config.trainingCooldownSeconds,
    courses:COURSES.map(key=>skillProgress(key,xp.get(key)??0))};
}

export async function train(ctx:Ctx,p:Params){
  const key=String(p.skill).trim().toLowerCase() as SkillKey;
  if(!COURSES.includes(key))throw new GameError('UNKNOWN_COURSE');
  if(!await here(ctx))throw new GameError('NO_ACADEMY_HERE');
  const prior=await getSkill(ctx,key);
  if(prior.nextAt===null)throw new GameError('SKILL_MASTERED');
  const c=ctx.character, cost=ctx.config.trainingCost;
  // Capped at mastery. Training grants only skill XP, not rank XP or money.
  const gain=Math.min(ctx.config.trainingSkillXp,300-prior.xp);
  await transfer(ctx,c.world_id,'training.fee',wallet(c.id),system('fees'),cost);
  return {skill:await learn(ctx,key,gain),gain,cost};
}
