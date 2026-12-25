// Abstract in-game production. All timing, yield, capacity and prices are virtual game values.
import { GameError } from '../errors.ts';
import { one, all, addItem, removeItem, audit, isDealer, type Ctx, type Params } from '../core.ts';
import { findItem, carriedSubstances } from '../gear.ts';
import { getSkill, learn, growCapacity, growYield } from '../skills.ts';
import { buy } from './city.ts';

async function dealer(ctx:Ctx){
  if(!ctx.config.substancesEnabled)throw new GameError('SUBSTANCES_OFF');
  if(!(await isDealer(ctx,ctx.character.id)))throw new GameError('DEALERS_ONLY');
}
async function atGrowShop(ctx:Ctx){
  if(!await one(ctx.db,"SELECT 1 FROM businesses WHERE district_id=$1 AND business_key='backroom' AND status='open'",[ctx.character.district_id]))
    throw new GameError('NO_GROW_HERE');
}
const plotRows=(ctx:Ctx)=>all(ctx.db,`SELECT p.code,d.name AS district,c.name AS city,p.yield_units AS yield_units,
    GREATEST(0,ceil(extract(epoch FROM p.ready_at-clock_timestamp())))::int AS wait,
    p.district_id=$2 AS here FROM grow_plots p JOIN districts d ON d.id=p.district_id
    JOIN cities c ON c.id=d.city_id WHERE p.character_id=$1 ORDER BY p.code`,[ctx.character.id,ctx.character.district_id]);

export async function list(ctx:Ctx){
  const skill=await getSkill(ctx,'growing'),plots=await plotRows(ctx);
  return {skill,plots,capacity:growCapacity(skill.level),enabled:ctx.config.substancesEnabled};
}
export async function plant(ctx:Ctx,p:Params){
  await dealer(ctx);await atGrowShop(ctx);
  const skill=await getSkill(ctx,'growing'),quantity=p.quantity,capacity=growCapacity(skill.level);
  const used=(await one(ctx.db,'SELECT count(*)::int AS n FROM grow_plots WHERE character_id=$1',[ctx.character.id])).n;
  if(quantity>capacity-used)throw new GameError('PLOT_LIMIT',{capacity,used});
  const seeds=await findItem(ctx,ctx.character.world_id,'seeds');
  await removeItem(ctx,ctx.character.id,seeds.id,quantity);
  const seconds=Math.min(86400,Math.max(1,Math.floor(ctx.config.growCycleSeconds)));
  const units=Math.min(growYield(skill.level),Math.floor(ctx.config.carryLimit));
  if(units<1)throw new GameError('INVENTORY_FULL');
  const plots=await all(ctx.db,`INSERT INTO grow_plots(character_id,district_id,yield_units,ready_at)
    SELECT $1,$2,$3,clock_timestamp()+make_interval(secs=>$4) FROM generate_series(1,$5::int) RETURNING code`,
    [ctx.character.id,ctx.character.district_id,units,seconds,quantity]);
  await audit(ctx,ctx.character,'grow.plant',null,{plots:plots.map(p=>p.code)});
  return {plots:plots.map(p=>p.code),seconds,quantity,capacity,used:used+quantity};
}
export async function harvest(ctx:Ctx,p:Params){
  await dealer(ctx);
  const plot=await one(ctx.db,`SELECT *,GREATEST(0,ceil(extract(epoch FROM ready_at-clock_timestamp())))::int AS wait
    FROM grow_plots WHERE character_id=$1 AND code=$2 FOR UPDATE`,[ctx.character.id,p.plot]);
  if(!plot)throw new GameError('PLOT_NOT_FOUND');
  if(plot.district_id!==ctx.character.district_id)throw new GameError('WRONG_GROW_LOCATION');
  if(plot.wait>0)throw new GameError('GROW_NOT_READY',{retryAfterSeconds:plot.wait});
  if((await carriedSubstances(ctx,ctx.character.id))+plot.yield_units>ctx.config.carryLimit)throw new GameError('INVENTORY_FULL');
  const item=await findItem(ctx,ctx.character.world_id,'greenleaf');
  // The plot is consumed and XP/items awarded in the same idempotent transaction.
  await addItem(ctx,ctx.character.id,item.id,plot.yield_units);
  await ctx.db.query('DELETE FROM grow_plots WHERE character_id=$1 AND code=$2',[ctx.character.id,p.plot]);
  const skill=await learn(ctx,'growing',15);
  await audit(ctx,ctx.character,'grow.harvest',null,{plot:p.plot,quantity:plot.yield_units});
  return {plot:p.plot,item:item.name,key:item.item_key,quantity:plot.yield_units,skill,xp:15};
}
export async function abandon(ctx:Ctx,p:Params){
  // Players can free a slot even after leaving the dealer job or disabling substances.
  const r=await ctx.db.query('DELETE FROM grow_plots WHERE character_id=$1 AND code=$2',[ctx.character.id,p.plot]);
  if(!r.rowCount)throw new GameError('PLOT_NOT_FOUND');
  await audit(ctx,ctx.character,'grow.abandon',null,{plot:p.plot});
  return {plot:p.plot};
}

export async function start(ctx:Ctx,p:Params){
  await dealer(ctx);await atGrowShop(ctx);
  // Use owned seeds first; top up at the existing game shop. No new real-world model.
  const seed=await findItem(ctx,ctx.character.world_id,'seeds');
  const held=(await one(ctx.db,'SELECT quantity FROM inventory_stacks WHERE character_id=$1 AND item_id=$2',[ctx.character.id,seed.id]))?.quantity??0;
  const missing=Math.max(0,p.quantity-held);
  const cost=missing?(await buy(ctx,{item:'seeds',quantity:missing})).cost:0;
  return {...await plant(ctx,p),cost};
}
