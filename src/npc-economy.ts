import {careerSkill,careerBonus,getSkill} from './skills.ts';
import {recoveringSql,careerGoal} from "./ambitions.ts";
import {freeVault,carrierCapacity} from './valuables.ts';
// Autonomous economic decisions use the same catalogue, stock, ledger, property,
// vault and equipment handlers as players. One resident per city cycle.
import {all,one,balance,transfer,wallet,bank,system,npcPocket,grantXp,emit,type Character,type World,type Ctx} from './core.ts';
import type {Config} from './config.ts';
import * as estate from './handlers/estate.ts';
import * as city from './handlers/city.ts';
import * as gear from './handlers/gear.ts';

export function npcCapital(role:string|undefined,c:Config){
  return Math.max(0,Math.floor(role==='kingpin'?c.npcKingpinCapital:role==='boss'?c.npcBossCapital:role==='police'?c.npcPoliceCapital:0));
}
export const availableBudget=(cash:number,savings:number,reserve:number)=>Math.max(0,cash+savings-reserve);
export function npcPurchase(offers:any[],held:any[],hasHome:boolean,level:number,budget:number,combatCapacity=1){
  const eligible=offers.filter(o=>Number(o.price)<=budget&&Number(o.price)>0&&Number(o.metadata.level??1)<=level&&!o.metadata.illegal&&!o.metadata.licence);
  const protection=eligible.filter(o=>o.metadata.slot==='armour'||o.metadata.slot==='weapon').filter(o=>!held.some(h=>h.slot===o.metadata.slot&&h.equipped&&h.condition_percent>0)&&held.filter(h=>h.slot===o.metadata.slot).length<combatCapacity);
  if(protection.length)return protection.sort((a,b)=>(Number(b.metadata.defence??0)+Number(b.metadata.attack??0))-(Number(a.metadata.defence??0)+Number(a.metadata.attack??0))||a.price-b.price)[0];
  if(level<2)return null;
  // NPCs prioritize equipment and buying a home before luxury.
  return eligible.filter(o=>o.metadata.valuable&&hasHome)
    .sort((a,b)=>Number(b.price)-Number(a.price))[0]??null;
}
export async function advanceNpcEconomy(w:World,cityId:string,npcs:Character[]){
  if(!npcs.length)return;
  const inserted=await all(w.db,`INSERT INTO npc_economy_state(character_id)
    SELECT unnest($1::uuid[]) ON CONFLICT DO NOTHING RETURNING character_id`,[npcs.map(n=>n.id)]);
  const byId=new Map(npcs.map(n=>[n.id,n]));
  for(const row of inserted){
    const n=byId.get(row.character_id);if(!n)continue;
    const capital=npcCapital(n.npc_role,w.config);
    if(capital)await transfer(w,n.world_id,'npc.initial.capital',system('npc_capital'),bank(n.id),Math.max(0,capital-Number(await balance(w,n.world_id,bank(n.id)))));
  }
  const n=await one(w.db,`SELECT c.*,${recoveringSql} AS recovering,COALESCE(j.base_pay_minor,0) AS pay,j.job_key
    FROM npc_economy_state s JOIN characters c ON c.id=s.character_id JOIN player_accounts a ON a.id=c.account_id
    LEFT JOIN employment_records e ON e.character_id=c.id AND e.status='active'
    LEFT JOIN job_definitions j ON j.id=e.job_id
    WHERE c.city_id=$1 AND c.status='active' AND a.is_npc AND a.status='active'
    ORDER BY s.last_action_at NULLS FIRST,c.level DESC,c.id LIMIT 1`,[cityId]);
  if(!n)return;
  const ctx:Ctx={...w,character:n};
  const cash=()=>npcPocket(w,n).then(Number),savings=()=>balance(w,n.world_id,bank(n.id)).then(Number);
  const reserve=Math.max(0,Math.floor(w.config.npcWalletReserve));
  const crewReserve=['kingpin','criminal'].includes(n.npc_role)?Math.max(reserve,w.config.crewCreateCost+100):reserve;
  const bonus=n.job_key?careerBonus((await getSkill(ctx,careerSkill(n.job_key))).level):0;
  const income=Math.min(85,Math.max(12,Math.floor(Number(n.pay)/3)+n.level*2+bonus));
  if(await savings()<w.config.npcSavingsCap)await transfer(w,n.world_id,'npc.career.income',system('npc_work'),bank(n.id),income);
  if(n.experience<100000)await grantXp(w,n.id,6,1);
  await estate.collect(ctx);
  const excess=Math.max(0,(await cash())-crewReserve);
  if(excess)await transfer(w,n.world_id,'npc.savings',wallet(n.id),bank(n.id),excess);
  let action='Working and saving';
  const finish=async(value:string,news?:string)=>{
    await w.db.query('UPDATE npc_economy_state SET last_action_at=now(),last_action=$2 WHERE character_id=$1',[n.id,value]);
    if(news)await emit(w,n,'npc.economy',news,'public');
  };
  if(n.recovering)return finish("Rebuilding savings after jail");
  const move=async(district:string)=>{
    if(district===n.district_id)return;
    await w.db.query('UPDATE characters SET district_id=$2,updated_at=now() WHERE id=$1',[n.id,district]);n.district_id=district;
  };
  const portfolio=await estate.list(ctx),owned=portfolio.properties.filter(p=>p.owned),home=owned.find(p=>p.home);
  let funds=await savings(),carried=await cash();
  const held=await all(w.db,`SELECT i.id,i.item_key AS key,i.name,i.metadata,i.metadata->>'slot' AS slot,s.condition_percent,
    EXISTS(SELECT 1 FROM equipment_slots q WHERE q.character_id=s.character_id AND q.item_id=s.item_id) AS equipped,
    EXISTS(SELECT 1 FROM player_trade_offers o WHERE o.seller_id=s.character_id AND o.item_id=s.item_id AND o.status='open') AS listed
    FROM inventory_stacks s JOIN items i ON i.id=s.item_id WHERE s.character_id=$1`,[n.id]);
  // Put spare, unlisted luxury items into the real home vault first.
  if(home){
    const spare=held.find(h=>h.metadata.valuable&&!h.equipped&&!h.listed);
    if(spare&&(await carrierCapacity(w,n.id)).capacity===0&&await freeVault(w,n.id,spare.id)){
      const deed=await one(w.db,`SELECT d.id,di.id AS district_id FROM property_deeds d JOIN property_definitions p ON p.property_key=d.property_key AND p.world_id=$2
        JOIN districts di ON di.city_id=d.city_id AND di.slug=p.district_slug WHERE d.character_id=$1 AND d.is_home AND d.city_id=$3
        AND NOT EXISTS(SELECT 1 FROM home_vault_items v WHERE v.deed_id=d.id AND v.item_id=$4)`,[n.id,n.world_id,n.city_id,spare.id]);
      if(deed){await move(deed.district_id);await estate.vaultStore(ctx,{item:spare.key});return finish('Securing valuables');}
    }
  }
  const equipable=held.find(h=>!h.equipped&&!h.listed&&h.condition_percent>0&&h.slot&&!h.metadata.illegal&&!h.metadata.licence&&Number(h.metadata.level??1)<=n.level&&!held.some(q=>q.slot===h.slot&&q.equipped));
  if(equipable){await gear.equip(ctx,{item:equipable.key});return finish('Equipped '+equipable.name);}
  const property=portfolio.properties.filter(p=>p.active&&!p.owned&&p.level<=n.level&&p.price+reserve<=funds).sort((a,b)=>a.price-b.price)[0];
  const maxProperties=Math.max(0,Math.min(10,Math.floor(w.config.npcMaxProperties)));
  // Establish a base before accumulating luxury; protect the new estate next.
  if(!home&&property&&maxProperties>0){await estate.buy(ctx,{property_id:property.id});return finish('Bought '+property.name,'🏠 '+n.name+' purchased '+property.name+'.');}
  if(home&&!home.security?.alarm&&funds>=w.config.homeAlarmCost+reserve){await estate.installAlarm(ctx);return finish('Installed home security');}
  // Property-minded residents save their next deposit before buying luxuries.
  const investor=n.npc_role==='worker'&&careerGoal(n)==='entrepreneur'&&!!home&&owned.length<maxProperties&&portfolio.properties.some(p=>p.active&&!p.owned&&p.level<=n.level&&p.price+reserve*3<=w.config.npcSavingsCap);
  if(investor&&property&&funds>=property.price+reserve*3){
    await estate.buy(ctx,{property_id:property.id});
    return finish('Invested in '+property.name,'🏙️ '+n.name+' invested in '+property.name+'.');
  }
  const offers=await all(w.db,`SELECT DISTINCT ON (i.id) i.id,i.item_key AS key,i.name,i.metadata,b.district_id,bi.unit_price_minor AS price
    FROM businesses b JOIN business_inventory bi ON bi.business_id=b.id JOIN items i ON i.id=bi.item_id
    WHERE b.city_id=$1 AND b.status='open' AND i.world_id=$2 AND bi.quantity>0 AND bi.unit_price_minor>0
    AND (i.metadata->>'slot' IN ('armour','weapon') OR i.metadata->>'valuable'='true')
    AND NOT EXISTS(SELECT 1 FROM inventory_stacks s WHERE s.character_id=$3 AND s.item_id=i.id)
    AND NOT EXISTS(SELECT 1 FROM home_vault_items v JOIN property_deeds d ON d.id=v.deed_id WHERE d.character_id=$3 AND v.item_id=i.id)
    ORDER BY i.id,bi.unit_price_minor,b.id`,[n.city_id,n.world_id,n.id]);
  const spendableWallet=Math.max(0,carried-crewReserve);
  const carry=await carrierCapacity(w,n.id);
  const eligibleOffers=[];
  for(const o of offers){
    if(!o.metadata.valuable||carry.used<carry.capacity||await freeVault(w,n.id,o.id))eligibleOffers.push(o);
  }
  const offer=npcPurchase(eligibleOffers,held,!!home,n.level,spendableWallet+Math.max(0,funds-reserve),carry.combatCapacity);
  // Retain enough bank balance for the next investment; wealthy residents can
  // collect several categories of valuables but not monopolize the shop.
  const luxuryCount=held.filter(h=>h.metadata.valuable).length+owned.reduce((n,p)=>n+(p.valuables??0),0);
  if(offer&&(!offer.metadata.valuable||(!investor&&luxuryCount<4))){
    const cost=Number(offer.price);
    await transfer(w,n.world_id,'npc.shopping.withdraw',bank(n.id),wallet(n.id),Math.max(0,cost-spendableWallet));
    await move(offer.district_id);await city.buy(ctx,{item:offer.key});await gear.equip(ctx,{item:offer.key});
    return finish('Acquired '+offer.name,offer.metadata.valuable?'💎 '+n.name+' acquired '+offer.name+'.':undefined);
  }
  if(property&&owned.length<maxProperties&&funds>=property.price+reserve*3){await estate.buy(ctx,{property_id:property.id});return finish('Invested in '+property.name,'🏙️ '+n.name+' invested in '+property.name+'.');}
  if(home&&n.level>=5&&luxuryCount>=2&&!home.security?.patrolActive&&funds>=w.config.homePatrolCost+reserve*5){await estate.hirePatrol(ctx);action='Hired home protection';}
  return finish(action);
}
