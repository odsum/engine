// Original fictional property market. All funds settle through the world-locked ledger.
import {hasVehicle,list as garage} from './vehicles.ts';
import {createHash} from 'node:crypto';
import { all, one, transfer, balance, bank, wallet, vault, system, emit, type Ctx, type Params } from '../core.ts';
import {findItem} from '../gear.ts';
import {vaultItems,storeValuable,takeValuable,carrierCapacity,settleCarried,propertyVaults,vaultLimit,assetStock,combatCount,combatLimit,luxuryCount} from '../valuables.ts';
import {securityStatus} from '../home-security.ts';
import { GameError } from '../errors.ts';
import { inventory, travel } from './city.ts';
import { list as gearList } from './gear.ts';
export const RENT_PERIOD_SECONDS=3600, RENT_CAP=6, RESALE_PERCENT=75;
const percent=(n:number,min=0,max=100)=>Math.max(min,Math.min(max,Math.floor(n)));
export function rentWindow(cursor:Date,now:Date,rent:number,cap=RENT_CAP){
  const periods=Math.max(0,Math.floor((+now-+cursor)/(RENT_PERIOD_SECONDS*1000)));
  return {periods,amount:Math.min(periods,cap)*rent,cursor:new Date(+cursor+periods*RENT_PERIOD_SECONDS*1000)};
}
export function marketQuote(base:number,city:string,key:string,day:string,swing:number,resale:number){
  // Shared daily UTC quote; no price reroll on refresh or per player.
  const range=percent(swing,0,30);
  const hash=createHash('sha256').update([city,key,day].join('|')).digest().readUInt32BE();
  const change=hash%(range*2+1)-range;
  const marketValue=Math.max(1,Math.floor(base*(100+change)/100));
  return {marketValue,marketChange:change,resale:Math.floor(marketValue*percent(resale)/100)};
}
export function mortgageQuote(price:number,downPercent:number,feePercent:number){
  const down=Math.min(price,Math.max(1,Math.ceil(price*percent(downPercent,10,100)/100)));
  const principal=price-down;
  return {down,principal,mortgage:principal+Math.ceil(principal*percent(feePercent,0,50)/100)};
}
export function settleRent(gross:number,debt:number){
  const debtPaid=Math.min(gross,debt);
  return {gross,debtPaid,net:gross-debtPaid,mortgage:debt-debtPaid};
}
const definitions=async(ctx:Ctx)=>{
  const rows=await all(ctx.db,`SELECT p.shortcut AS id,p.property_key AS key,p.name,p.district_slug AS district,p.price_minor AS price,p.rent_minor AS rent,p.min_level AS level,p.vault_slots AS slots,p.active,d.name AS "districtName",d.id AS "districtId",
    to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD') AS day FROM property_definitions p LEFT JOIN districts d ON d.city_id=$2 AND d.slug=p.district_slug WHERE p.world_id=$1 ORDER BY p.shortcut`,[ctx.character.world_id,ctx.character.city_id]);
  return rows.map(p=>({...p,...marketQuote(p.price,ctx.character.city_id,p.key,p.day,ctx.config.propertyMarketSwingPercent,ctx.config.propertyResalePercent)}));
};
const definition=async(ctx:Ctx,id:number,buying=false)=>{const x=(await definitions(ctx)).find(p=>p.id===id);if(!x||(buying&&(!x.active||!x.districtName)))throw new GameError('UNKNOWN_PROPERTY');return x;};
const deeds=async(ctx:Ctx)=>all(ctx.db,'SELECT *,clock_timestamp() AS observed_at FROM property_deeds WHERE character_id=$1 AND city_id=$2 ORDER BY property_key',[ctx.character.id,ctx.character.city_id]);
const getDeed=async(ctx:Ctx,id:number)=>{const p=await definition(ctx,id);const d=(await deeds(ctx)).find(d=>d.property_key===p.key);if(!d)throw new GameError('PROPERTY_NOT_OWNED');return {p,d};};
const pickHome=async(ctx:Ctx)=>{
  const d=(await deeds(ctx)).find(d=>d.is_home);
  if(!d)return null;
  const p=(await definitions(ctx)).find(p=>p.key===d.property_key);
  return p?{p,d}:null;
};
export async function list(ctx:Ctx){
  const rows=await deeds(ctx),owned=new Map(rows.map(r=>[r.property_key,r]));
  const properties=await Promise.all((await definitions(ctx)).filter(p=>p.active&&p.districtName||owned.has(p.key)).map(async p=>{
    const d=owned.get(p.key),mortgage=Number(d?.mortgage_minor??0);
    const pending=d?rentWindow(d.rent_cursor,d.observed_at,d.rent_minor,ctx.config.propertyRentCapHours).amount:0;
    const quote=mortgageQuote(p.marketValue,ctx.config.propertyDownPaymentPercent,ctx.config.propertyMortgageFeePercent);
    return {id:p.id,key:p.key,name:p.name,district:p.district,districtName:p.districtName??p.district,level:p.level,active:p.active,
      price:p.marketValue,marketValue:p.marketValue,marketChange:p.marketChange,resale:p.resale,owned:!!d,home:!!d?.is_home,
      pending,rent:d?.rent_minor??p.rent,mortgage,down:quote.down,financedDebt:quote.mortgage,equity:p.resale-mortgage,
      valuables:d?(await vaultItems(ctx,d.id)).length:0,vaultCapacity:vaultLimit(ctx,p.slots),vault:d?await balance(ctx,ctx.character.world_id,vault(d.id)):0,security:d?securityStatus(d,ctx.config):null};
  }));
  return {properties,pending:properties.reduce((n,p)=>n+p.pending,0),rentPerHour:properties.filter(p=>p.owned).reduce((n,p)=>n+p.rent,0),cap:ctx.config.propertyRentCapHours};
}
async function purchase(ctx:Ctx,p:Params,financed:boolean){
  const c=ctx.character,d=await definition(ctx,p.property_id,true);
  if(c.level<d.level)throw new GameError('LEVEL_TOO_LOW',{required:d.level});
  const owned=await deeds(ctx);
  if(owned.some(x=>x.property_key===d.key))throw new GameError('PROPERTY_OWNED');
  const quote=mortgageQuote(d.marketValue,ctx.config.propertyDownPaymentPercent,ctx.config.propertyMortgageFeePercent);
  const cost=financed?quote.down:d.marketValue,mortgage=financed?quote.mortgage:0;
  await transfer(ctx,c.world_id,'property.buy',bank(c.id),system('property_sales'),cost);
  if(financed)await transfer(ctx,c.world_id,'property.loan',system('property_mortgages'),system('property_sales'),quote.principal);
  const first=!owned.some(d=>d.is_home);
  await ctx.db.query('INSERT INTO property_deeds(character_id,city_id,property_key,purchase_minor,rent_minor,is_home,mortgage_minor) VALUES ($1,$2,$3,$4,$5,$6,$7)',[c.id,c.city_id,d.key,d.marketValue,d.rent,first,mortgage]);
  if(first)await settleCarried(ctx,c.id);
  await emit(ctx,c,'estate.purchased',`🏠 New deed: ${d.name}${first?' · Home base set':''}`);
  return {id:d.id,name:d.name,cost,rent:d.rent,mortgage,home:first,district:d.district};
}
export const buy=(ctx:Ctx,p:Params)=>purchase(ctx,p,false);
export const finance=(ctx:Ctx,p:Params)=>purchase(ctx,p,true);
async function settleDeed(ctx:Ctx,d:any){
  const c=ctx.character,accrued=rentWindow(d.rent_cursor,d.observed_at,d.rent_minor,ctx.config.propertyRentCapHours);
  const result=settleRent(accrued.amount,Number(d.mortgage_minor));
  if(!accrued.periods)return result;
  await ctx.db.query('UPDATE property_deeds SET rent_cursor=$2,mortgage_minor=$3 WHERE id=$1',[d.id,accrued.cursor,result.mortgage]);
  await transfer(ctx,c.world_id,'property.rent.loan',system('property_rent'),system('property_mortgages'),result.debtPaid);
  await transfer(ctx,c.world_id,'property.rent',system('property_rent'),bank(c.id),result.net);
  return result;
}
export async function collect(ctx:Ctx){
  let total=0,debtPaid=0;
  for(const d of await deeds(ctx)){const r=await settleDeed(ctx,d);total+=r.net;debtPaid+=r.debtPaid;}
  return {total,debtPaid};
}
export async function pay(ctx:Ctx,p:Params){
  const c=ctx.character,{p:def,d}=await getDeed(ctx,p.property_id);
  if(!d.mortgage_minor)throw new GameError('NO_MORTGAGE');
  const applied=Math.min(Number(d.mortgage_minor),p.amount);
  await transfer(ctx,c.world_id,'property.loan.repay',bank(c.id),system('property_mortgages'),applied);
  await ctx.db.query('UPDATE property_deeds SET mortgage_minor=mortgage_minor-$2 WHERE id=$1',[d.id,applied]);
  return {id:def.id,name:def.name,paid:applied,mortgage:Number(d.mortgage_minor)-applied,district:def.district};
}
export async function sell(ctx:Ctx,p:Params){
  const c=ctx.character,{p:def,d}=await getDeed(ctx,p.property_id);
  const owned=await deeds(ctx);
  if(await one(ctx.db,'SELECT 1 FROM owned_vehicles WHERE deed_id=$1',[d.id]))throw new GameError('GARAGE_NOT_EMPTY');
  if((await vaultItems(ctx,d.id)).length)throw new GameError('VAULT_NOT_EMPTY');
  if(d.is_home&&owned.length===1&&await luxuryCount(ctx,c.id)>1)throw new GameError('VAULT_NOT_EMPTY');
  const rent=await settleDeed(ctx,d),debt=rent.mortgage,price=def.resale;
  const saved=await balance(ctx,c.world_id,vault(d.id));
  await transfer(ctx,c.world_id,'property.vault.close',vault(d.id),bank(c.id),saved);
  await transfer(ctx,c.world_id,'property.sale.loan',system('property_sales'),system('property_mortgages'),Math.min(price,debt));
  if(debt>price)await transfer(ctx,c.world_id,'property.sale.shortfall',bank(c.id),system('property_mortgages'),debt-price);
  await transfer(ctx,c.world_id,'property.sell',system('property_sales'),bank(c.id),Math.max(0,price-debt));
  await ctx.db.query('DELETE FROM property_deeds WHERE id=$1',[d.id]);
  if(d.is_home)await ctx.db.query(`UPDATE property_deeds SET is_home=true WHERE id=(SELECT id FROM property_deeds WHERE character_id=$1 AND city_id=$2 ORDER BY acquired_at,id LIMIT 1)`,[c.id,c.city_id]);
  return {id:def.id,name:def.name,price:price-debt,rent:rent.net,debtPaid:debt+rent.debtPaid,vaultReturned:saved,marketValue:def.marketValue,district:def.district};
}
// The existing durable outbox is also the private incident history. Restrict
// by authenticated character ID and visibility; never match public story text.
export const PERSONAL_ALERT_TYPES=['home.raid.alert','crime.mugged','crime.attacked','npc.protection.retaliation','npc.protection.warning','police.searched','police.arrest.details','police.released','court.verdict','hospital.admitted','hospital.recovered','trade.received','organization.invited'];
export async function personalAlerts(ctx:Ctx){
  const c=ctx.character;
  return all(ctx.db,`SELECT id,event_type AS type,payload->>'text' AS text,created_at AS at
    FROM game_events WHERE world_id=$1 AND actor_character_id=$2
      AND visibility='character_private' AND event_type=ANY($3::text[])
      AND jsonb_typeof(payload->'text')='string'
    ORDER BY id DESC LIMIT 25`,[c.world_id,c.id,PERSONAL_ALERT_TYPES]);
}
export async function homeStatus(ctx:Ctx){
  const current=await pickHome(ctx),c=ctx.character;
  const incidents=await all(ctx.db,`SELECT i.property_name AS property,i.sleeping,i.defended,i.alarm,i.patrol,i.outcome,i.lost_minor AS loss,i.lost_item_name AS "lostItem",i.vault_opened AS "vaultOpened",i.occurred_at AS "at",
      a.name AS attacker FROM home_incidents i JOIN characters a ON a.id=i.attacker_id WHERE i.owner_id=$1 ORDER BY i.occurred_at DESC LIMIT 5`,[c.id]);
  const bag=(await inventory(ctx)).items,gear=await gearList(ctx),alerts=await personalAlerts(ctx),carry=await carrierCapacity(ctx,c.id);
  const vaults=await Promise.all((await propertyVaults(ctx,c.id)).map(async v=>({code:v.code,name:v.name,district:v.district,here:v.here,home:v.is_home,capacity:vaultLimit(ctx,v.slots),used:v.used,items:await vaultItems(ctx,v.id)})));
  return {garage:await garage(ctx),home:current?{id:current.p.id,name:current.p.name,district:current.p.district,districtName:current.p.districtName??current.p.district,
    here:current.p.districtId===c.district_id,capacity:vaultLimit(ctx,current.p.slots),valuables:vaults.find(v=>v.home)?.items??[],vault:await balance(ctx,c.world_id,vault(current.d.id)),mortgage:Number(current.d.mortgage_minor),security:securityStatus(current.d,ctx.config)}:null,bag,gear,incidents,alerts,vaults,carrier:{capacity:carry.capacity,combatCapacity:carry.combatCapacity,used:carry.used,luxuryUsed:await luxuryCount(ctx,c.id)}};
}
export async function selectHome(ctx:Ctx,p:Params){
  if(p.property_id===undefined)return homeStatus(ctx);
  const {d}=await getDeed(ctx,p.property_id),c=ctx.character;
  // The home flag changes only the base. Each property's items and cash
  // remain physically assigned to that deed, including when switching home.
  // One base per city. Cash vault balances remain with their deeds.
  await ctx.db.query('UPDATE property_deeds SET is_home=false WHERE character_id=$1 AND city_id=$2 AND is_home AND id<>$3',[c.id,c.city_id,d.id]);
  await ctx.db.query('UPDATE property_deeds SET is_home=true WHERE id=$1',[d.id]);
  await settleCarried(ctx,c.id);
  return homeStatus(ctx);
}
export async function goHome(ctx:Ctx){
  const current=await pickHome(ctx);if(!current)throw new GameError('NO_HOME');
  const {p}=current,c=ctx.character;
  if(p.districtId===c.district_id)return {district:p.districtName,districtSlug:p.district,name:p.name};
  const cd=await one(ctx.db,`SELECT ceil(extract(epoch FROM available_at-now()))::int AS wait FROM cooldowns WHERE character_id=$1 AND action_key='city.travel' AND available_at>now()`,[c.id]);
  if(cd&&!await hasVehicle(ctx,c.id))throw new GameError('COOLDOWN_ACTIVE',{retryAfterSeconds:cd.wait});
  const result=await travel(ctx,{district:p.district});
  await ctx.db.query(`INSERT INTO cooldowns(character_id,action_key,available_at) VALUES ($1,'city.travel',now()+make_interval(secs=>$2::int)) ON CONFLICT(character_id,action_key) DO UPDATE SET available_at=EXCLUDED.available_at`,[c.id,ctx.config.travelCooldownSeconds]);
  return {...result,name:p.name};
}
async function vaultMove(ctx:Ctx,p:Params,deposit:boolean){
  const current=await pickHome(ctx);if(!current)throw new GameError('NO_HOME');
  const c=ctx.character,{p:def,d}=current;
  if(def.districtId!==c.district_id)throw new GameError('HOME_NOT_HERE');
  const safe=vault(d.id);
  await transfer(ctx,c.world_id,deposit?'vault.deposit':'vault.withdraw',deposit?wallet(c.id):safe,deposit?safe:wallet(c.id),p.amount);
  return {name:def.name,amount:p.amount,vault:await balance(ctx,c.world_id,safe),district:def.district};
}
export const vaultDeposit=(ctx:Ctx,p:Params)=>vaultMove(ctx,p,true);
export const vaultWithdraw=(ctx:Ctx,p:Params)=>vaultMove(ctx,p,false);
async function vaultItemMove(ctx:Ctx,p:Params,store:boolean){
 const h=await pickHome(ctx);if(!h)throw new GameError('NO_HOME');
 const c=ctx.character,item=await findItem(ctx,c.world_id,p.item);
 if(store){
   // Use the current district's owned property as the entry point. If full,
   // the game's storage service routes the unit to the next available deed.
   const local=(await propertyVaults(ctx,c.id)).find(v=>v.here);
   if(!local)throw new GameError('HOME_NOT_HERE');
   const v=await storeValuable(ctx,c.id,local.id,item);
   return {item:item.name,key:item.item_key,name:v.name};
 }
 const s=await assetStock(ctx,c.id,item.id);
 if(!s?.deed_id)throw new GameError('VAULT_ITEM_NOT_FOUND');
 const v=(await propertyVaults(ctx,c.id)).find(v=>v.id===s.deed_id);
 if(!v)throw new GameError('VAULT_ITEM_NOT_FOUND');
 if(!v.here)throw new GameError('HOME_NOT_HERE',{district:v.district});
 if(item.metadata.valuable){
   const carry=await carrierCapacity(ctx,c.id);
   if(carry.used>=carry.capacity)throw new GameError('CARRIER_FULL');
 }else if(await combatCount(ctx,c.id,item.metadata.slot)>=await combatLimit(ctx,c.id))throw new GameError('COMBAT_BAG_FULL',{slot:item.metadata.slot});
 await takeValuable(ctx,c.id,v.id,item.id);
 return {item:item.name,key:item.item_key,name:v.name};
}
export const vaultStore=(ctx:Ctx,p:Params)=>vaultItemMove(ctx,p,true);
export const vaultTake=(ctx:Ctx,p:Params)=>vaultItemMove(ctx,p,false);

// Remote purchase from the bank: no need to travel to your own home just to hire security.
async function upgradeSecurity(ctx:Ctx,patrol:boolean){
  const current=await pickHome(ctx);if(!current)throw new GameError('NO_HOME');
  const {p,d}=current,c=ctx.character,security=securityStatus(d,ctx.config);
  if(patrol?security.patrolActive:security.alarm)throw new GameError(patrol?'HOME_PATROL_ACTIVE':'HOME_ALARM_INSTALLED');
  const cost=patrol?security.patrolCost:security.alarmCost;
  await transfer(ctx,c.world_id,patrol?'home.security.patrol':'home.security.alarm',bank(c.id),system('home_security'),cost);
  const fresh=await one(ctx.db,patrol?
    'UPDATE property_deeds SET patrol_until=now()+make_interval(secs=>$2::int) WHERE id=$1 RETURNING *,now() AS observed_at':
    'UPDATE property_deeds SET alarm_installed=true WHERE id=$1 RETURNING *,now() AS observed_at',
    patrol?[d.id,security.patrolSeconds]:[d.id]);
  const result=securityStatus(fresh,ctx.config);
  await emit(ctx,c,'estate.security',patrol?`🚔 Police detail hired · ${p.name} · ${Math.ceil(result.remainingSeconds/60)} min protection`:`🛡️ Alarm installed · ${p.name} · Home security upgraded`);
  return {name:p.name,district:p.district,cost,security:result};
}
export const installAlarm=(ctx:Ctx)=>upgradeSecurity(ctx,false);
export const hirePatrol=(ctx:Ctx)=>upgradeSecurity(ctx,true);
