// All movements run inside the world transaction; a unit has one location.
import {all,one,addItem,removeItem,type World} from './core.ts';
import {GameError} from './errors.ts';
export const activeHome=(w:World,owner:string)=>one(w.db,`SELECT d.id FROM property_deeds d JOIN characters c ON c.id=d.character_id
 WHERE d.character_id=$1 AND d.city_id=c.city_id AND d.is_home`,[owner]);
export const assetStock= (w:World,owner:string,item:string)=>one(w.db,`SELECT s.id,s.character_id,s.item_id,s.quantity,s.condition_percent,s.metadata,NULL::uuid AS deed_id FROM inventory_stacks s WHERE s.character_id=$1 AND s.item_id=$2
 UNION ALL SELECT NULL::uuid AS id,d.character_id,v.item_id,1,v.condition_percent,v.metadata,d.id FROM home_vault_items v JOIN property_deeds d ON d.id=v.deed_id
 WHERE d.character_id=$1 AND v.item_id=$2 ORDER BY deed_id NULLS FIRST LIMIT 1`,[owner,item]);
export async function vaultItems(w:World,deed:string){
 return all(w.db,`SELECT i.item_key AS key,i.name,i.shortcut AS code,v.condition_percent AS condition,
 v.metadata->>'upgrade' AS upgrade,1 AS quantity,i.metadata->>'slot' AS slot,i.metadata @> '{"valuable":true}'::jsonb AS valuable,
 o.code AS "saleCode",o.price_minor AS "salePrice",o.quantity AS "saleQuantity"
 FROM home_vault_items v JOIN items i ON i.id=v.item_id JOIN property_deeds d ON d.id=v.deed_id
 LEFT JOIN player_trade_offers o ON o.seller_id=d.character_id AND o.item_id=v.item_id AND o.status='open'
 WHERE v.deed_id=$1 ORDER BY i.name`,[deed]);
}
// Each deed owns its physical storage. Existing over-capacity vaults are never
// truncated; new transfers skip them until the owner frees a slot.
export const vaultLimit=(w:World,slots=4)=>Math.max(1,Math.min(100,Math.floor(Number(w.config.propertyVaultSlots)||12),Math.floor(Number(slots)||4)));
export const vaultable=(item:any)=>!!item.metadata?.valuable||['weapon','armour'].includes(item.metadata?.slot);
export async function propertyVaults(w:World,owner:string){
 return all(w.db,`SELECT d.id,d.is_home,d.property_key,p.shortcut AS code,p.name,p.district_slug AS district,
   p.vault_slots AS slots,di.id=c.district_id AS here,(SELECT count(*)::int FROM home_vault_items v WHERE v.deed_id=d.id) AS used
   FROM property_deeds d JOIN characters c ON c.id=d.character_id AND c.city_id=d.city_id
   JOIN property_definitions p ON p.world_id=c.world_id AND p.property_key=d.property_key
   LEFT JOIN districts di ON di.city_id=d.city_id AND di.slug=p.district_slug
   WHERE d.character_id=$1 ORDER BY d.is_home DESC,d.acquired_at,d.id`,[owner]);
}
export async function freeVault(w:World,owner:string,itemId:string,preferred?:string){
 const vaults=await propertyVaults(w,owner);
 const existing=await all(w.db,`SELECT v.deed_id FROM home_vault_items v JOIN property_deeds d ON d.id=v.deed_id
   WHERE d.character_id=$1 AND v.item_id=$2`,[owner,itemId]);
 const ordered=[...vaults].sort((a,b)=>Number(b.id===preferred)-Number(a.id===preferred));
 return ordered.find(v=>v.used<vaultLimit(w,v.slots)&&!existing.some(e=>e.deed_id===v.id))??null;
}
export async function combatCount(w:World,owner:string,slot:string){
 return (await one(w.db,`SELECT COALESCE(sum(s.quantity),0)::int AS n FROM inventory_stacks s JOIN items i ON i.id=s.item_id
 WHERE s.character_id=$1 AND i.metadata->>'slot'=$2`,[owner,slot])).n;
}
export async function requireCombatSpace(w:World,owner:string,item:any){
 const slot=item.metadata?.slot;
 if(['weapon','armour'].includes(slot)&&await combatCount(w,owner,slot)>=await combatLimit(w,owner))throw new GameError('COMBAT_BAG_FULL',{slot});
}
// A worn, functioning carrier is a container, not the luxury object it carries.
const carrierCondition=`s.condition_percent>0 AND (i.metadata @> '{"carrier":true}'::jsonb OR i.item_key IN ('leather-purse','designer-handbag','silk-clutch','carrier-bag','shiftline-bag'))`;
export async function luxuryCount(w:World,owner:string){
 return (await one(w.db,`SELECT COALESCE(sum(s.quantity),0)::int AS n FROM inventory_stacks s JOIN items i ON i.id=s.item_id
 WHERE s.character_id=$1 AND i.metadata @> '{"valuable":true}'::jsonb AND NOT EXISTS(
 SELECT 1 FROM equipment_slots q WHERE q.character_id=s.character_id AND q.item_id=s.item_id AND ${carrierCondition})`,[owner])).n;
}
export async function requireValuableSpace(w:World,owner:string,itemId:string){
 if(await assetStock(w,owner,itemId))throw new GameError('ALREADY_OWNED');
 const home=await activeHome(w,owner);
 if(!home){
   if(await luxuryCount(w,owner)>=1)throw new GameError('LUXURY_BAG_FULL');
   return null;
 }
 const carrier=await carrierCapacity(w,owner);
 if(carrier.used<carrier.capacity)return null;
 const v=await freeVault(w,owner,itemId,home.id);
 if(!v)throw new GameError('VAULT_FULL');
 return v;
}
// Loot fills carried slots first. Combat gear can overflow to an owned vault
// only for theft, while ordinary weapon purchases retain their carried limit.
export async function lootDestination(w:World,owner:string,item:any){
 if(item.metadata?.valuable)return requireValuableSpace(w,owner,item.id);
 if(!vaultable(item))throw new GameError('NOT_VALUABLE');
 if(await assetStock(w,owner,item.id))throw new GameError('ALREADY_OWNED');
 if(await combatCount(w,owner,item.metadata.slot)<await combatLimit(w,owner))return null;
 const v=await freeVault(w,owner,item.id);
 if(!v)throw new GameError('COMBAT_BAG_FULL',{slot:item.metadata.slot});
 return v;
}
export async function storeValuable(w:World,owner:string,deed:string,item:any){
 if(!vaultable(item))throw new GameError('NOT_VALUABLE');
 const stack=await one(w.db,'SELECT * FROM inventory_stacks WHERE character_id=$1 AND item_id=$2',[owner,item.id]);
 if(!stack)throw new GameError('INSUFFICIENT_ITEMS');
 if(await one(w.db,'SELECT 1 FROM equipment_slots WHERE character_id=$1 AND item_id=$2',[owner,item.id]))throw new GameError('UNEQUIP_FIRST');
 const v=await freeVault(w,owner,item.id,deed);
 if(!v)throw new GameError('VAULT_FULL');
 // Listed items retain their reservation and physical condition.
 await w.db.query('INSERT INTO home_vault_items(deed_id,item_id,condition_percent,metadata) VALUES($1,$2,$3,$4)',[v.id,item.id,stack.condition_percent,stack.metadata]);
 if(stack.quantity>1)await w.db.query('UPDATE inventory_stacks SET quantity=quantity-1,updated_at=now() WHERE id=$1',[stack.id]);
 else await w.db.query('DELETE FROM inventory_stacks WHERE id=$1',[stack.id]);
 return v;
}
async function receiveAt(w:World,recipient:string,item:any,row:any,destination:any){
 if(!destination){
   await addItem(w,recipient,item.id,1);
   await w.db.query('UPDATE inventory_stacks SET condition_percent=$3,metadata=$4 WHERE character_id=$1 AND item_id=$2',[recipient,item.id,row.condition_percent,row.metadata??{}]);
 }else await w.db.query('INSERT INTO home_vault_items(deed_id,item_id,condition_percent,metadata) VALUES($1,$2,$3,$4)',[destination.id,item.id,row.condition_percent,row.metadata??{}]);
 return destination;
}
export async function receiveValuable(w:World,recipient:string,item:any,row:any){
 return receiveAt(w,recipient,item,row,await requireValuableSpace(w,recipient,item.id));
}
export async function removeAsset(w:World,owner:string,item:string,row:any,quantity=1){
 if(row.deed_id){
   if(quantity!==1)throw new GameError('INSUFFICIENT_ITEMS');
   if(await one(w.db,"SELECT 1 FROM player_trade_offers WHERE seller_id=$1 AND item_id=$2 AND status='open'",[owner,item]))throw new GameError('ITEM_ON_SALE');
   await w.db.query('DELETE FROM home_vault_items WHERE deed_id=$1 AND item_id=$2',[row.deed_id,item]);
 }else await removeItem(w,owner,item,quantity);
}
async function listed(w:World,owner:string,item:string){return !!await one(w.db,"SELECT 1 FROM player_trade_offers WHERE seller_id=$1 AND item_id=$2 AND status='open'",[owner,item]);}
export async function takeValuable(w:World,recipient:string,deed:string,itemId:string){
 const row=await one(w.db,'SELECT v.* FROM home_vault_items v JOIN property_deeds d ON d.id=v.deed_id WHERE v.deed_id=$1 AND v.item_id=$2 AND d.character_id=$3',[deed,itemId,recipient]);
 if(!row)throw new GameError('VAULT_ITEM_NOT_FOUND');
 if(await listed(w,recipient,itemId))throw new GameError('ITEM_ON_SALE');
 if(await one(w.db,'SELECT 1 FROM inventory_stacks WHERE character_id=$1 AND item_id=$2',[recipient,itemId]))throw new GameError('ALREADY_OWNED');
 await addItem(w,recipient,itemId,1);
 await w.db.query('UPDATE inventory_stacks SET condition_percent=$3,metadata=$4 WHERE character_id=$1 AND item_id=$2',[recipient,itemId,row.condition_percent,row.metadata]);
 await w.db.query('DELETE FROM home_vault_items WHERE deed_id=$1 AND item_id=$2',[deed,itemId]);
}
export async function hasCarrier(w:World,owner:string){
 return !!await one(w.db,`SELECT 1 FROM equipment_slots q JOIN items i ON i.id=q.item_id
 JOIN inventory_stacks s ON s.character_id=q.character_id AND s.item_id=q.item_id
 WHERE q.character_id=$1 AND ${carrierCondition}`,[owner]);
}
export const combatLimit=async(w:World,owner:string)=>(await hasCarrier(w,owner))?2:1;
// Promote a usable reserve only after the equipped item breaks or is stolen.
export async function activateReserve(w:World,owner:string,slot:string){
 if(!['weapon','armour'].includes(slot)||!await hasCarrier(w,owner))return;
 const r=await one(w.db,`SELECT i.id FROM inventory_stacks s JOIN items i ON i.id=s.item_id JOIN characters c ON c.id=s.character_id
 WHERE s.character_id=$1 AND i.metadata->>'slot'=$2 AND s.condition_percent>0 AND c.level>=COALESCE((i.metadata->>'level')::int,1)
 AND NOT EXISTS(SELECT 1 FROM equipment_slots q JOIN inventory_stacks x ON x.character_id=q.character_id AND x.item_id=q.item_id WHERE q.character_id=$1 AND q.slot=$2 AND x.condition_percent>0)
 AND NOT EXISTS(SELECT 1 FROM player_trade_offers o WHERE o.seller_id=$1 AND o.item_id=i.id AND o.status='open')
 ORDER BY s.condition_percent DESC,i.id LIMIT 1`,[owner,slot]);
 if(r)await w.db.query(`INSERT INTO equipment_slots(character_id,slot,item_id) VALUES($1,$2,$3) ON CONFLICT(character_id,slot) DO UPDATE SET item_id=EXCLUDED.item_id`,[owner,slot,r.id]);
}
export async function carrierCapacity(w:World,owner:string){
 const carrier=await hasCarrier(w,owner);
 const spare=await all(w.db,`SELECT i.*,s.id AS stack_id FROM inventory_stacks s JOIN items i ON i.id=s.item_id
 WHERE s.character_id=$1 AND i.metadata @> '{"valuable":true}'::jsonb
 AND NOT EXISTS(SELECT 1 FROM equipment_slots q WHERE q.character_id=s.character_id AND q.item_id=s.item_id) ORDER BY i.id`,[owner]);
 return {capacity:carrier?1:0,combatCapacity:carrier?2:1,used:spare.length,spare};
}
export async function settleCarried(w:World,owner:string,strict=false){
 const h=await activeHome(w,owner);
 if(!h){if(strict&&await luxuryCount(w,owner)>1)throw new GameError('LUXURY_BAG_FULL');return;}
 const {capacity,spare,combatCapacity}=await carrierCapacity(w,owner);
 for(const i of spare.slice(capacity)){
   try{await storeValuable(w,owner,h.id,i);}
   catch(e){if(strict||!(e instanceof GameError)||e.code!=='VAULT_FULL')throw e;}
 }
 // A lost/broken carrier reduces the limit, but never destroys legacy or
 // overflow gear. Move unequipped units into available owned vaults.
 for(const slot of ['weapon','armour']){
   let excess=await combatCount(w,owner,slot)-combatCapacity;
   if(excess<=0)continue;
   const rows=await all(w.db,`SELECT i.*,s.quantity FROM inventory_stacks s JOIN items i ON i.id=s.item_id WHERE s.character_id=$1 AND i.metadata->>'slot'=$2 AND NOT EXISTS(SELECT 1 FROM equipment_slots q WHERE q.character_id=s.character_id AND q.item_id=s.item_id) ORDER BY s.condition_percent,i.id`,[owner,slot]);
   for(const row of rows){if(excess<=0)break;try{await storeValuable(w,owner,h.id,row);excess--;}catch(e){if(!(e instanceof GameError)||e.code!=='VAULT_FULL')throw e;}}
 }
}
export function chooseValuable<T>(rows:T[],roll:number):T|undefined{
 return rows[Math.min(rows.length-1,Math.max(0,Math.floor(roll*rows.length)))];
}
export type LootReceipt={name:string;storage:string};
export async function raidValuable(w:World,deed:string,recipient:string):Promise<LootReceipt|undefined>{
 const rows=await all(w.db,`SELECT i.*,v.condition_percent,v.metadata AS item_metadata,d.character_id AS victim
 FROM home_vault_items v JOIN items i ON i.id=v.item_id JOIN property_deeds d ON d.id=v.deed_id
 WHERE v.deed_id=$1 AND NOT EXISTS(SELECT 1 FROM inventory_stacks s WHERE s.character_id=$2 AND s.item_id=v.item_id)
 AND NOT EXISTS(SELECT 1 FROM home_vault_items x JOIN property_deeds h ON h.id=x.deed_id WHERE h.character_id=$2 AND x.item_id=v.item_id)
 ORDER BY i.id`,[deed,recipient]);
 const eligible=[];
 for(const x of rows){try{await lootDestination(w,recipient,x);eligible.push(x);}catch(e){if(!(e instanceof GameError))throw e;}}
 const chosen=chooseValuable(eligible,w.rng());if(!chosen)return;
 await w.db.query("UPDATE player_trade_offers SET status='cancelled' WHERE seller_id=$1 AND item_id=$2 AND status='open'",[chosen.victim,chosen.id]);
 const destination=await receiveAt(w,recipient,chosen,{condition_percent:chosen.condition_percent,metadata:chosen.item_metadata},await lootDestination(w,recipient,chosen));
 await w.db.query('DELETE FROM home_vault_items WHERE deed_id=$1 AND item_id=$2',[deed,chosen.id]);return {name:chosen.name,storage:destination?.name??'Bag'};
}
// First mug exposes equipped combat gear only. A repeat within the exposure
// window exposes carried reserves/luxuries; if none exist combat gear is eligible.
export function robberyCandidates(rows:any[],exposed:boolean){
 const combat=rows.filter(x=>x.equipped&&['weapon','armour'].includes(x.item_definition?.slot));
 const bag=rows.filter(x=>!x.equipped||x.item_definition?.valuable);
 return exposed&&bag.length?bag:combat;
}
export async function mugValuable(w:World,victim:string,recipient:string):Promise<LootReceipt|undefined>{
 if(await one(w.db,"SELECT 1 FROM cooldowns WHERE character_id=$1 AND action_key='valuables.victim' AND available_at>now()",[victim]))return;
 const exposed=!!await one(w.db,"SELECT 1 FROM cooldowns WHERE character_id=$1 AND action_key='valuables.bag_exposed' AND available_at>now()",[victim]);
 const rows=await all(w.db,`SELECT s.*,i.name,i.metadata AS item_definition,EXISTS(SELECT 1 FROM equipment_slots q WHERE q.character_id=s.character_id AND q.item_id=s.item_id) AS equipped FROM inventory_stacks s JOIN items i ON i.id=s.item_id
 WHERE s.character_id=$1 AND (i.metadata @> '{"valuable":true}'::jsonb OR i.metadata->>'slot' IN ('weapon','armour'))
 AND NOT EXISTS(SELECT 1 FROM inventory_stacks r WHERE r.character_id=$2 AND r.item_id=s.item_id)
 AND NOT EXISTS(SELECT 1 FROM home_vault_items v JOIN property_deeds d ON d.id=v.deed_id WHERE d.character_id=$2 AND v.item_id=s.item_id)
 ORDER BY s.item_id`,[victim,recipient]);
 const eligible=[];
 for(const x of robberyCandidates(rows,exposed)){
   try{await lootDestination(w,recipient,{id:x.item_id,metadata:x.item_definition});eligible.push(x);}
   catch(e){if(!(e instanceof GameError))throw e;}
 }
 const chosen=chooseValuable(eligible,w.rng());
 const cooldown=Math.max(1,Number(w.config.npcVictimCooldownSeconds)||600);
 await w.db.query(`INSERT INTO cooldowns(character_id,action_key,available_at) VALUES($1,'valuables.victim',now()+make_interval(secs=>$2::int))
 ON CONFLICT(character_id,action_key) DO UPDATE SET available_at=EXCLUDED.available_at`,[victim,cooldown]);
 if(exposed)await w.db.query("DELETE FROM cooldowns WHERE character_id=$1 AND action_key='valuables.bag_exposed'",[victim]);
 else await w.db.query(`INSERT INTO cooldowns(character_id,action_key,available_at) VALUES($1,'valuables.bag_exposed',now()+make_interval(secs=>$2::int))
 ON CONFLICT(character_id,action_key) DO UPDATE SET available_at=EXCLUDED.available_at`,[victim,Math.max(cooldown+1,Math.floor(Number(w.config.bagExposureSeconds)||1800))]);
 if(!chosen)return;
 await w.db.query("UPDATE player_trade_offers SET status='cancelled' WHERE seller_id=$1 AND item_id=$2 AND status='open'",[victim,chosen.item_id]);
 const item={id:chosen.item_id,metadata:chosen.item_definition};
 const destination=await receiveAt(w,recipient,item,chosen,await lootDestination(w,recipient,item));
 await removeItem(w,victim,chosen.item_id,1);
 if(chosen.equipped)await activateReserve(w,victim,item.metadata.slot);
 await settleCarried(w,victim);
 return {name:chosen.name,storage:destination?.name??'Bag'};
}
