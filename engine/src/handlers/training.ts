// Paid community workshops use the existing skill ladder; no second XP system.
import { GameError } from '../errors.ts';
import { all, one, transfer, wallet, system, type Ctx, type Params } from '../core.ts';
import { getSkill, learn, skillProgress, type SkillKey } from '../skills.ts';

export const COURSES:SkillKey[]=['conditioning','creative','communication','technology','hospitality','healthcare','logistics','service','mechanical','education','civic','commerce'];
const location=async(ctx:Ctx)=>one(ctx.db,"SELECT id,slug,name,shortcut FROM districts WHERE city_id=$1 AND slug=$2",[ctx.character.city_id,ctx.config.academyDistrict]);
const courses=async(ctx:Ctx)=>all(ctx.db,"SELECT skill_key,title FROM skill_definitions WHERE world_id=$1 AND academy_enabled ORDER BY sort_order,skill_key",[ctx.character.world_id]);

export async function academy(ctx:Ctx){
  const records=await all(ctx.db,'SELECT skill_key,xp FROM character_skills WHERE character_id=$1',[ctx.character.id]);
  const xp=new Map(records.map(r=>[r.skill_key,Number(r.xp)]));
  const place=await location(ctx);
  return {here:place?.id===ctx.character.district_id,district:place?.name??ctx.config.academyDistrict,districtSlug:place?.slug,travelCode:place?.shortcut??place?.slug,cost:ctx.config.trainingCost,gain:ctx.config.trainingSkillXp,seconds:ctx.config.trainingCooldownSeconds,
    courses:(await courses(ctx)).map(r=>skillProgress(r.skill_key,xp.get(r.skill_key)??0,r.title))};
}

export async function train(ctx:Ctx,p:Params){
  const key=String(p.skill).trim().toLowerCase() as SkillKey;
  if(!(await courses(ctx)).some(r=>r.skill_key===key))throw new GameError('UNKNOWN_COURSE');
  const place=await location(ctx);
  if(place?.id!==ctx.character.district_id)throw new GameError('NO_ACADEMY_HERE',{district:place?.name??ctx.config.academyDistrict,travelCode:place?.shortcut??place?.slug});
  const prior=await getSkill(ctx,key);
  if(prior.nextAt===null)throw new GameError('SKILL_MASTERED');
  const c=ctx.character, cost=ctx.config.trainingCost;
  // Capped at mastery. Training grants only skill XP, not rank XP or money.
  const gain=Math.min(ctx.config.trainingSkillXp,300-prior.xp);
  await transfer(ctx,c.world_id,'training.fee',wallet(c.id),system('fees'),cost);
  return {skill:await learn(ctx,key,gain),gain,cost};
}

export async function gym(ctx:Ctx){
 const c=ctx.character;
 if(!await one(ctx.db,"SELECT 1 FROM districts WHERE id=$1 AND slug='downtown'",[c.district_id]))throw new GameError('ACADEMY_WRONG_DISTRICT');
 await transfer(ctx,c.world_id,'gym.training',wallet(c.id),system('fees'),ctx.config.gymCost);
 return {skill:await learn(ctx,'conditioning',ctx.config.gymSkillXp),cost:ctx.config.gymCost};
}
