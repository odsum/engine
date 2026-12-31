// Entirely virtual vehicle ownership and one-roll encounters.
import {all,one,bank,system,transfer,emit,findPlayer,grantXp,type Ctx,type Params} from '../core.ts';
import {GameError} from '../errors.ts';
import {recordCrime,ready,jail} from './crime.ts';
import {securityStatus,securityModifiers} from '../home-security.ts';
export const hasVehicle=async(ctx:Pick<Ctx,'db'>,id:string)=>!!await one(ctx.db,'SELECT 1 FROM owned_vehicles WHERE character_id=$1 LIMIT 1',[id]);
const home=(ctx:Ctx)=>one(ctx.db,'SELECT id FROM property_deeds WHERE character_id=$1 AND city_id=$2 AND is_home',[ctx.character.id,ctx.character.city_id]);
const slot=async(ctx:Ctx,id:string)=> (await one(ctx.db,'SELECT n FROM generate_series(1,100) n WHERE NOT EXISTS(SELECT 1 FROM owned_vehicles v WHERE v.character_id=$1 AND v.code=n) ORDER BY n LIMIT 1',[id]))?.n;
export function carChance(level:number,security:number,penalty=0){return Math.max(.08,Math.min(.75,.68+Math.min(20,level)*.008-security*.006-penalty));}
export async function list(ctx:Ctx){
 const c=ctx.character;
 const catalog=await all(ctx.db,`SELECT i.item_key AS key,i.name,i.shortcut AS code,bi.unit_price_minor AS price,bi.quantity AS stock,(i.metadata->>'security')::int AS security,(i.metadata->>'level')::int AS level FROM items i JOIN business_inventory bi ON bi.item_id=i.id JOIN businesses b ON b.id=bi.business_id WHERE i.world_id=$1 AND b.city_id=$2 AND b.business_key='dealership' AND b.status='open' AND i.metadata @> '{"vehicle":true}' ORDER BY i.shortcut`,[c.world_id,c.city_id]);
 const owned=await all(ctx.db,`SELECT v.code,i.item_key AS key,i.name,i.base_value_minor AS price,p.name AS property,p.shortcut AS "propertyCode",p.district_slug AS district FROM owned_vehicles v JOIN items i ON i.id=v.item_id JOIN property_deeds d0 ON d0.id=v.deed_id JOIN property_definitions p ON p.world_id=i.world_id AND p.property_key=d0.property_key WHERE v.character_id=$1 ORDER BY v.code`,[c.id]);
 const shop=await one(ctx.db,"SELECT d.slug AS district,d.name,d.shortcut FROM businesses b JOIN districts d ON d.id=b.district_id WHERE b.city_id=$1 AND b.business_key='dealership' AND b.status='open'",[c.city_id]);
 return {catalog,owned,shop,home:!!await home(ctx)};
}
export async function buy(ctx:Ctx,p:Params){
 const c=ctx.character,h=await home(ctx);
 const shop=await one(ctx.db,"SELECT id FROM businesses WHERE city_id=$1 AND district_id=$2 AND business_key='dealership' AND status='open'",[c.city_id,c.district_id]);if(!shop)throw new GameError('NO_DEALERSHIP');if(!h)throw new GameError('NO_HOME');
 const i=await one(ctx.db,`SELECT * FROM items WHERE world_id=$1 AND metadata @> '{"vehicle":true}' AND (item_key=$2 OR lower(name)=lower($2))`,[c.world_id,p.item]);
 if(!i)throw new GameError('ITEM_NOT_FOUND');if(c.level<Number(i.metadata.level))throw new GameError('LEVEL_TOO_LOW',{required:i.metadata.level});
 if(await one(ctx.db,'SELECT 1 FROM owned_vehicles WHERE character_id=$1 AND item_id=$2',[c.id,i.id]))throw new GameError('ALREADY_OWNED');
 const code=await slot(ctx,c.id);if(!code)throw new GameError('INVENTORY_FULL');
 const stock=await one(ctx.db,'UPDATE business_inventory SET quantity=quantity-1 WHERE business_id=$1 AND item_id=$2 AND quantity>0 RETURNING unit_price_minor',[shop.id,i.id]);
 if(!stock)throw new GameError('OUT_OF_STOCK');
 await transfer(ctx,c.world_id,'vehicle.buy',bank(c.id),system('vehicle_sales'),Number(stock.unit_price_minor));
 await ctx.db.query('INSERT INTO owned_vehicles(character_id,deed_id,item_id,code) VALUES($1,$2,$3,$4)',[c.id,h.id,i.id,code]);
 return {name:i.name,code,cost:Number(stock.unit_price_minor)};
}
export async function sell(ctx:Ctx,p:Params){
 const c=ctx.character,v=await one(ctx.db,'SELECT v.*,i.name,i.base_value_minor FROM owned_vehicles v JOIN items i ON i.id=v.item_id WHERE v.character_id=$1 AND v.code=$2',[c.id,p.code]);
 if(!v)throw new GameError('ITEM_NOT_FOUND');const total=Math.floor(v.base_value_minor*ctx.config.vehicleResalePercent/100);
 await ctx.db.query('DELETE FROM owned_vehicles WHERE character_id=$1 AND code=$2',[c.id,p.code]);
 await ctx.db.query("UPDATE business_inventory SET quantity=quantity+1 WHERE item_id=$1 AND business_id IN (SELECT id FROM businesses WHERE city_id=$2 AND business_key='dealership')",[v.item_id,c.city_id]);
 await transfer(ctx,c.world_id,'vehicle.sell',system('vehicle_sales'),bank(c.id),total);return {name:v.name,total};
}
export async function park(ctx:Ctx,p:Params){
 const h=await home(ctx);if(!h)throw new GameError('NO_HOME');
 const r=await ctx.db.query('UPDATE owned_vehicles SET deed_id=$3 WHERE character_id=$1 AND code=$2',[ctx.character.id,p.code,h.id]);if(!r.rowCount)throw new GameError('ITEM_NOT_FOUND');return {code:p.code};
}
export async function heistCar(ctx:Ctx,target:string,code:number){
 await ready(ctx);const c=ctx.character;if(c.health<20)throw new GameError('TOO_HURT');if(c.level<ctx.config.homeRaidMinLevel)throw new GameError('LEVEL_TOO_LOW',{required:ctx.config.homeRaidMinLevel});
 const t=await findPlayer(ctx,target,false,true),h=await home(ctx);if(!h)throw new GameError('NO_HOME');if(t.level<ctx.config.homeRaidMinLevel)throw new GameError('RAID_PROTECTED');
 const v=await one(ctx.db,`SELECT v.*,i.name,i.metadata,d.alarm_installed,d.patrol_until,d.raid_ready_at,now() AS observed_at,di.id AS district_id,di.slug,di.shortcut FROM owned_vehicles v JOIN items i ON i.id=v.item_id JOIN property_deeds d ON d.id=v.deed_id JOIN property_definitions p ON p.world_id=i.world_id AND p.property_key=d.property_key JOIN districts di ON di.city_id=d.city_id AND di.slug=p.district_slug WHERE v.character_id=$1 AND v.code=$2`,[t.id,code]);
 if(!v)throw new GameError('ITEM_NOT_FOUND');if(c.district_id!==v.district_id)throw new GameError('RAID_WRONG_DISTRICT',{district:v.slug,travel:v.shortcut});
 if(v.raid_ready_at&&+v.raid_ready_at>Date.now()||await one(ctx.db,"SELECT 1 FROM cooldowns WHERE character_id=$1 AND action_key='home.victim' AND available_at>now()",[t.id]))throw new GameError('RAID_PROTECTED');
 if(await one(ctx.db,'SELECT 1 FROM owned_vehicles WHERE character_id=$1 AND item_id=$2',[c.id,v.item_id]))throw new GameError('ALREADY_OWNED');
 const newCode=await slot(ctx,c.id);if(!newCode)throw new GameError('INVENTORY_FULL');
 const security=securityStatus(v,ctx.config),mod=securityModifiers(security.alarm,security.patrolActive,ctx.config);
 const roll=ctx.rng(),chance=carChance(c.level,v.metadata.security,mod.reduceWin),status=roll<chance?'success':roll<chance+(1-chance)*Math.min(.9,.45+mod.increaseCatch)?'arrested':'failed';
 if(status==='success'){await ctx.db.query('UPDATE owned_vehicles SET character_id=$3,deed_id=$4,code=$5 WHERE character_id=$1 AND code=$2',[t.id,code,c.id,h.id,newCode]);if(t.is_npc)await grantXp(ctx,c.id,40,1);}
 for(const [id,key,seconds] of [[c.id,'heist',ctx.config.heistCooldownSeconds],[t.id,'home.victim',ctx.config.homeRaidCooldownSeconds]])await ctx.db.query('INSERT INTO cooldowns(character_id,action_key,available_at) VALUES($1,$2,now()+make_interval(secs=>$3::int)) ON CONFLICT(character_id,action_key) DO UPDATE SET available_at=EXCLUDED.available_at',[id,key,seconds]);
 const caseId=await recordCrime(ctx,c,'theft',status,45,true,t.id,{vehicle:v.name});
 if(status==='arrested'){const k=await one(ctx.db,'SELECT id FROM police_cases WHERE crime_record_id=$1',[caseId]);if(k)await jail(ctx,c,k.id,null,'vehicle_heist_caught');}
 await emit(ctx,t,'home.raid.alert',`🚗 ${c.name} ${status==='success'?'stole':'tried to steal'} your ${v.name}.`);
 await emit(ctx,c,'vehicle.heist',`🚗 ${c.name} ${status==='success'?'stole':'attempted a heist on'} ${t.name}'s ${v.name}.`,'public');
 return {kind:'vehicle',target:t.name,status,loot:status==='success'?v.name:undefined,total:0,arrested:status==='arrested',district:v.slug};
}
