// Original virtual city property portfolios. Rent settles through the ledger under the world lock.
import { all, one, transfer, bank, system, type Ctx, type Params } from '../core.ts';
import { GameError } from '../errors.ts';

export const RENT_PERIOD_SECONDS=3600, RENT_CAP=6, RESALE_PERCENT=75;
export function rentWindow(cursor:Date,now:Date,rent:number,cap=RENT_CAP){
  const periods=Math.max(0,Math.floor((+now-+cursor)/(RENT_PERIOD_SECONDS*1000)));
  return {periods,amount:Math.min(periods,cap)*rent,cursor:new Date(+cursor+periods*RENT_PERIOD_SECONDS*1000)};
}
const definitions=(ctx:Ctx)=>all(ctx.db,`SELECT p.shortcut AS id,p.property_key AS key,p.name,p.district_slug AS district,p.price_minor AS price,p.rent_minor AS rent,p.min_level AS level,p.active,d.name AS "districtName" FROM property_definitions p LEFT JOIN districts d ON d.city_id=$2 AND d.slug=p.district_slug WHERE p.world_id=$1 ORDER BY p.shortcut`,[ctx.character.world_id,ctx.character.city_id]);
const definition=async(ctx:Ctx,id:number, buying=false)=>{const x=(await definitions(ctx)).find(p=>p.id===id);if(!x||(buying&&(!x.active||!x.districtName)))throw new GameError('UNKNOWN_PROPERTY');return x;};
const deeds=async(ctx:Ctx)=>all(ctx.db,'SELECT *,clock_timestamp() AS observed_at FROM property_deeds WHERE character_id=$1 AND city_id=$2 ORDER BY property_key',[ctx.character.id,ctx.character.city_id]);

export async function list(ctx:Ctx){
  const rows=await deeds(ctx),owned=new Map(rows.map(r=>[r.property_key,r]));
  const properties=(await definitions(ctx)).filter(p=>p.active&&p.districtName||owned.has(p.key)).map(p=>{
    const d=owned.get(p.key);
    return {...p,districtName:p.districtName??p.district,owned:!!d,pending:d?rentWindow(d.rent_cursor,d.observed_at,d.rent_minor,ctx.config.propertyRentCapHours).amount:0,
      ...(d?{rent:d.rent_minor,resale:Math.floor(d.purchase_minor*ctx.config.propertyResalePercent/100)}:{})};
  });
  return {properties,pending:properties.reduce((n,p)=>n+p.pending,0),rentPerHour:properties.filter(p=>p.owned).reduce((n,p)=>n+p.rent,0),cap:ctx.config.propertyRentCapHours};
}

export async function buy(ctx:Ctx,p:Params){
  const c=ctx.character,d=await definition(ctx,p.property_id,true);
  if(c.level<d.level)throw new GameError('LEVEL_TOO_LOW',{required:d.level});
  if(await one(ctx.db,'SELECT 1 FROM property_deeds WHERE character_id=$1 AND city_id=$2 AND property_key=$3',[c.id,c.city_id,d.key]))throw new GameError('PROPERTY_OWNED');
  await transfer(ctx,c.world_id,'property.buy',bank(c.id),system('property_sales'),d.price);
  await ctx.db.query('INSERT INTO property_deeds(character_id,city_id,property_key,purchase_minor,rent_minor) VALUES ($1,$2,$3,$4,$5)',[c.id,c.city_id,d.key,d.price,d.rent]);
  return {name:d.name,cost:d.price,rent:d.rent};
}

export async function collect(ctx:Ctx){
  const c=ctx.character,rows=await deeds(ctx);let total=0;
  for(const d of rows){
    const accrued=rentWindow(d.rent_cursor,d.observed_at,d.rent_minor,ctx.config.propertyRentCapHours);
    if(!accrued.periods)continue;
    await ctx.db.query('UPDATE property_deeds SET rent_cursor=$4 WHERE character_id=$1 AND city_id=$2 AND property_key=$3',[c.id,c.city_id,d.property_key,accrued.cursor]);
    total+=accrued.amount;
  }
  if(total)await transfer(ctx,c.world_id,'property.rent',system('property_rent'),bank(c.id),total);
  return {total};
}

export async function sell(ctx:Ctx,p:Params){
  const c=ctx.character,d=await definition(ctx,p.property_id);
  const row=await one(ctx.db,'SELECT *,clock_timestamp() AS observed_at FROM property_deeds WHERE character_id=$1 AND city_id=$2 AND property_key=$3',[c.id,c.city_id,d.key]);
  if(!row)throw new GameError('PROPERTY_NOT_OWNED');
  const rent=rentWindow(row.rent_cursor,row.observed_at,row.rent_minor,ctx.config.propertyRentCapHours).amount;
  const price=Math.floor(row.purchase_minor*ctx.config.propertyResalePercent/100);
  await ctx.db.query('DELETE FROM property_deeds WHERE character_id=$1 AND city_id=$2 AND property_key=$3',[c.id,c.city_id,d.key]);
  await transfer(ctx,c.world_id,'property.sell',system('property_sales'),bank(c.id),price);
  if(rent)await transfer(ctx,c.world_id,'property.rent',system('property_rent'),bank(c.id),rent);
  return {name:d.name,price,rent};
}
