import {heistCar} from './vehicles.ts';
import {rememberBusinessRaid} from '../npc-protection.ts';
// Fictional one-command encounters. No real-world tactics: only virtual
// stats, randomized outcomes, police cases, and bounded transfers.
import {remember} from '../relationships.ts';
import {raidValuable,requireValuableSpace,receiveValuable} from '../valuables.ts';
import {all,one,between,balance,transfer,vault,wallet,addItem,emit,grantXp,type Ctx,type Params,type Character} from '../core.ts';
import {GameError} from '../errors.ts';
import {gear,wear,settleEffects,spendEnergy} from '../gear.ts';
import {recordCrime,jail,ready} from './crime.ts';
import {securityStatus,securityModifiers} from '../home-security.ts';
import {learn,getSkill} from '../skills.ts';

export function raidLoot(cash:number,cap:number,pct:number){
  return Math.max(0,Math.min(cash,Math.floor(Math.max(0,cap)),Math.floor(cash*Math.max(0,Math.min(100,pct))/100)));
}
// A separate fictional skill check after the property encounter. No client roll.
export function vaultChance(level:number,skill:number,difficulty:number){
 return Math.max(.1,Math.min(.9,.65+Math.min(30,level)*.01+Math.min(5,skill)*.045-Math.max(0,Math.min(100,difficulty))*.005));
}
export function raidResult(roll:number,advantage:number,defended:boolean,sleeping:boolean,security={reduceWin:0,increaseCatch:0}){
  const win=Math.max(.05,Math.max(.12,Math.min(.7,.48+advantage*.018-(defended?.16:0)-(sleeping?.08:0)))-security.reduceWin);
  const caught=Math.min(.98,win+(1-win)*Math.min(.98,(sleeping?.68:.48)+security.increaseCatch));
  return roll<win?'success':roll<caught?'arrested':'failed';
}
const cooldown=(ctx:Ctx,id:string,key:string,seconds:number)=>ctx.db.query(`INSERT INTO cooldowns(character_id,action_key,available_at)
 VALUES ($1,$2,now()+make_interval(secs=>$3::int)) ON CONFLICT(character_id,action_key) DO UPDATE SET available_at=EXCLUDED.available_at`,[id,key,Math.max(1,Math.floor(seconds))]);
const setRaidReady=(ctx:Ctx,kind:'home'|'business',id:string,seconds:number)=>ctx.db.query(
  kind==='home'?'UPDATE property_deeds SET raid_ready_at=now()+make_interval(secs=>$2::int) WHERE id=$1':'UPDATE businesses SET raid_ready_at=now()+make_interval(secs=>$2::int) WHERE id=$1',[id,Math.max(1,Math.floor(seconds))]);
const propertyTarget=(ctx:Ctx,name:string)=>one(ctx.db,`SELECT c.*,a.is_npc,COALESCE(c.session_nick,c.name) AS name,d.id AS deed_id,d.raid_ready_at,d.alarm_installed,d.patrol_until,now() AS observed_at,p.name AS property_name,p.vault_difficulty,di.id AS home_district_id,di.slug AS home_slug,di.name AS home_district,
    di.shortcut AS travel_code, c.last_played_at>now()-make_interval(secs=>$4::int) AS recently_active
    FROM characters c JOIN player_accounts a ON a.id=c.account_id
    JOIN property_deeds d ON d.character_id=c.id AND d.city_id=c.city_id
    JOIN property_definitions p ON p.world_id=c.world_id AND p.property_key=d.property_key
    JOIN districts di ON di.city_id=c.city_id AND di.slug=p.district_slug
    WHERE c.world_id=$1 AND c.city_id=$2 AND c.status='active' AND a.status='active'
    AND (lower(c.name)=lower($3) OR lower(c.session_nick)=lower($3) OR (a.is_npc AND lower(replace(c.name,'"',''))=lower($3)) OR EXISTS(SELECT 1 FROM platform_identities i WHERE i.account_id=c.account_id AND lower(i.provider_user_id)=lower(ltrim($3,'@'))))
    ORDER BY EXISTS(SELECT 1 FROM platform_identities i WHERE i.account_id=c.account_id AND lower(i.provider_user_id)=lower(ltrim($3,'@'))) DESC,(di.id=$5) DESC,d.is_home DESC,c.id,d.id LIMIT 1`,[ctx.character.world_id,ctx.character.city_id,name,ctx.config.npcRecentSeconds,ctx.character.district_id]);
const businessTarget=(ctx:Ctx,name:string)=>one(ctx.db,`SELECT b.*,d.name AS district_name,d.slug,d.shortcut AS travel_code,d.security_rating,
    EXISTS(SELECT 1 FROM bank_locations l WHERE l.business_id=b.id AND l.active) AS bank
    FROM businesses b JOIN districts d ON d.id=b.district_id
    WHERE b.city_id=$1 AND b.status='open' AND (lower(b.name)=lower($2) OR lower(b.business_key)=lower($2))
    ORDER BY (lower(b.name)=lower($2)) DESC,b.id LIMIT 1`,[ctx.character.city_id,name]);
const safeWait=(date:Date|null|undefined)=>date?Math.max(0,Math.ceil((+date-Date.now())/1000)):0;
async function preflight(ctx:Ctx){
  await ready(ctx);
  if(ctx.character.health<20)throw new GameError('TOO_HURT');
  if(ctx.character.level<ctx.config.homeRaidMinLevel)throw new GameError('LEVEL_TOO_LOW',{required:ctx.config.homeRaidMinLevel});
}
function here(ctx:Ctx,districtId:string,slug:string,code:number|null){
  if(ctx.character.district_id!==districtId)throw new GameError('RAID_WRONG_DISTRICT',{district:slug,travel:code??slug});
}
async function arrestIfCaught(ctx:Ctx,crimeId:string,status:string){
  if(status!=='arrested')return null;
  const k=await one(ctx.db,'SELECT id FROM police_cases WHERE crime_record_id=$1',[crimeId]);
  // Immediate arrest uses the same case and court pipeline as a police arrest.
  await ctx.db.query('UPDATE police_case_suspects SET suspicion_score=100 WHERE case_id=$1 AND character_id=$2',[k.id,ctx.character.id]);
  return jail(ctx,ctx.character,k.id,null,'property_heist_caught');
}
async function damage(ctx:Ctx,target:Character,amount:number){
  await ctx.db.query('UPDATE characters SET health=GREATEST(1,health-$2) WHERE id=$1',[target.id,amount]);
}
async function homeRaid(ctx:Ctx,t:any){
  const c=ctx.character;
  if(t.id===c.id||ctx.excludedAccounts?.includes(t.account_id))throw new GameError('RAID_INVALID_TARGET');
  if(t.level<ctx.config.homeRaidMinLevel)throw new GameError('RAID_PROTECTED');
  here(ctx,t.home_district_id,t.home_slug,t.travel_code);
  const wait=safeWait(t.raid_ready_at);
  const victimCd=await one(ctx.db,`SELECT 1 FROM cooldowns WHERE character_id=$1 AND action_key='home.victim' AND available_at>now()`,[t.id]);
  if(wait||victimCd)throw new GameError('RAID_PROTECTED');
  // HTTP adapters supply authenticated game presence + leased room roster.
  // Standalone engine adapters fall back to recent gameplay rather than guessing.
  const online=t.is_npc===true||(ctx.onlineAccounts!==undefined?ctx.onlineAccounts.includes(t.account_id):t.recently_active===true);
  const sleeping=!online;
  const defended=sleeping?ctx.rng()<.55:t.district_id===t.home_district_id;
  await settleEffects(ctx,c.world_id);
  const me=await gear(ctx,c.id),them=defended?await gear(ctx,t.id):null;
  const advantage=(c.level+(me.attack+me.defence)*.3)-(defended?t.level+(them!.attack+them!.defence)*.3:1);
  const security=securityStatus(t,ctx.config);
  const status=raidResult(ctx.rng(),advantage,defended,sleeping,securityModifiers(security.alarm,security.patrolActive,ctx.config));
  let total=0, loot:string|undefined,lootStorage:string|undefined,vaultOpened:boolean|null=null;
  if(status==='success'){
    const skill=await getSkill(ctx,'streetwise');
    vaultOpened=ctx.rng()<vaultChance(c.level,skill.level,t.vault_difficulty);
    if(vaultOpened){
    total=raidLoot(await balance(ctx,c.world_id,vault(t.deed_id)),ctx.config.homeRaidLossCap,ctx.config.homeRaidLossPercent);
    await transfer(ctx,c.world_id,'home.raid',vault(t.deed_id),wallet(c.id),total);
    const receipt=await raidValuable(ctx,t.deed_id,c.id);loot=receipt?.name;lootStorage=receipt?.storage;
    }
    if(defended)await damage(ctx,t,between(ctx.rng,5,12));
  }else if(defended)await damage(ctx,c,between(ctx.rng,6,16));
  await spendEnergy(ctx,c.id);if(defended)await spendEnergy(ctx,t.id);
  await wear(ctx,c.id);
  // Only the initiator's gear wears; offline defenders cannot be knocked out or farmed.
  await cooldown(ctx,c.id,'heist',ctx.config.heistCooldownSeconds);
  await cooldown(ctx,t.id,'home.victim',ctx.config.homeRaidCooldownSeconds);
  await setRaidReady(ctx,'home',t.deed_id,ctx.config.homeRaidCooldownSeconds);
  if(t.is_npc)await remember(ctx,t.id,c.id,'robbery');
  const crimeId=await recordCrime(ctx,c,sleeping?'aggravated_burglary':'burglary',status,sleeping?65:45,true,t.id,{deedId:t.deed_id,sleeping,defended,alarm:security.alarm,patrol:security.patrolActive,loss:total,item:loot,vaultOpened});
  await ctx.db.query(`INSERT INTO home_incidents(deed_id,owner_id,attacker_id,property_name,sleeping,defended,alarm,patrol,outcome,lost_minor,crime_id,lost_item_name,vault_opened)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,[t.deed_id,t.id,c.id,t.property_name,sleeping,defended,security.alarm,security.patrolActive,status,total,crimeId,loot??null,vaultOpened]);
  await emit(ctx,t,'home.raid.alert',`🏠 Home alert · ${c.name} targeted ${t.property_name}${sleeping?' while you were sleeping':''} · ${status==='success'?(vaultOpened?'Vault loss '+total+(loot?' + '+loot:''):'Vault stayed locked'):status==='arrested'?'Suspect arrested':'Attempt stopped'} · ${security.patrolActive?'Police detail responded':security.alarm?'Alarm triggered':'Police notified'}.`);
  const arrest=await arrestIfCaught(ctx,crimeId,status);
  await emit(ctx,c,'crime.property_raid',`🚨 A home raid in ${t.home_district}: ${status==='arrested'?'suspect arrested':status==='success'?'police investigating':'attempt stopped'}.`,'public');
  // No PvP experience rewards; only the targeted home vault is exposed.
  return {kind:'home',target:t.name,status,defended,sleeping,total,loot,lootStorage,vaultOpened,district:t.home_slug,arrested:!!arrest,police:true};
}
async function shopRaid(ctx:Ctx,b:any){
  if(b.bank)throw new GameError('USE_BANK_HEIST');
  here(ctx,b.district_id,b.slug,b.travel_code);
  if(safeWait(b.raid_ready_at))throw new GameError('RAID_PROTECTED');
  const c=ctx.character;await settleEffects(ctx,c.world_id);
  const me=await gear(ctx,c.id);
  const security=Math.max(0,Math.min(100,Number(b.security_rating)||0))/100;
  const status=raidResult(ctx.rng(),c.level+me.attack*.3-4,true,false,{reduceWin:security*.12,increaseCatch:security*.15});
  let total=0,loot:string|undefined;
  if(status==='success'){
    total=Math.max(0,Math.min(await balance(ctx,c.world_id,{kind:'business',key:b.id}),Math.floor(ctx.config.businessRaidCashCap)));
    await transfer(ctx,c.world_id,'business.raid',{kind:'business',key:b.id},wallet(c.id),total);
    // Transfer one real stock unit if it fits. Never mint items or duplicate equipment.
    const candidates=await all(ctx.db,`SELECT i.id,i.name,i.metadata FROM business_inventory bi JOIN items i ON i.id=bi.item_id
      LEFT JOIN inventory_stacks s ON s.character_id=$2 AND s.item_id=i.id
      WHERE bi.business_id=$1 AND bi.quantity>0 AND bi.unit_price_minor>0 AND (i.metadata @> '{"valuable":true}'::jsonb OR NOT (i.metadata ?| array['slot','substance','growSeed','illegal','vehicle']))
      AND COALESCE(s.quantity,0)<i.max_stack ORDER BY i.base_value_minor,i.id LIMIT 30`,[b.id,c.id]);
    for(const goods of candidates){
      if(goods.metadata.valuable){
        try{await requireValuableSpace(ctx,c.id,goods.id);}catch(e){if(e instanceof GameError)continue;throw e;}
        await receiveValuable(ctx,c.id,goods,{condition_percent:100,metadata:{}});
      }else await addItem(ctx,c.id,goods.id,1);
      await ctx.db.query('UPDATE business_inventory SET quantity=quantity-1 WHERE business_id=$1 AND item_id=$2',[b.id,goods.id]);loot=goods.name;break;
    }
    if(total||loot){await grantXp(ctx,c.id,25,1);await learn(ctx,'streetwise',12);}
  }else await damage(ctx,c,between(ctx.rng,6,18));
  await spendEnergy(ctx,c.id);
  await wear(ctx,c.id);await cooldown(ctx,c.id,'heist',ctx.config.heistCooldownSeconds);
  await setRaidReady(ctx,'business',b.id,ctx.config.businessRaidCooldownSeconds);
  const crimeId=await recordCrime(ctx,c,'business_robbery',status,50,true,undefined,{businessId:b.id,loss:total,item:loot});
  await rememberBusinessRaid(ctx,b.id);
  const arrest=await arrestIfCaught(ctx,crimeId,status);
  await emit(ctx,c,'crime.business_raid',`🚨 ${b.name} raid: ${status==='arrested'?'suspect arrested':status==='success'?'police investigating':'attempt stopped'}.`,'public');
  return {kind:'business',target:b.name,business:b.business_key,status,total,loot,district:b.slug,arrested:!!arrest,police:true};
}
export async function target(ctx:Ctx,p:Params,kind?:'home'|'business'){
  await preflight(ctx);
  const car=String(p.target).match(/^(.+)\s+car\s+(\d+)$/i);
  if(!kind&&car)return heistCar(ctx,car[1],Number(car[2]));
  if(kind!=='business'){
    const t=await propertyTarget(ctx,p.target);
    if(t)return homeRaid(ctx,t);
    if(kind==='home')throw new GameError('RAID_TARGET_NOT_FOUND');
  }
  const b=await businessTarget(ctx,p.target);
  if(b)return shopRaid(ctx,b);
  throw new GameError('RAID_TARGET_NOT_FOUND');
}
export const house=(ctx:Ctx,p:Params)=>target(ctx,p,'home');
export const business=(ctx:Ctx,p:Params)=>target(ctx,p,'business');
