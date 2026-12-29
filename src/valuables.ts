// World mutations run inside the engine's world transaction lock. Every move
// has one source and one destination; never synthesize a duplicate valuable.
import {all,one,addItem,removeItem,type World} from './core.ts';
import {GameError} from './errors.ts';
export async function vaultItems(w:World,deed:string){
 return all(w.db,`SELECT i.item_key AS key,i.name,i.shortcut AS code,v.condition_percent AS condition,
 v.metadata->>'upgrade' AS upgrade,1 AS quantity FROM home_vault_items v JOIN items i ON i.id=v.item_id
 WHERE v.deed_id=$1 ORDER BY i.name`,[deed]);
}
export async function storeValuable(w:World,owner:string,deed:string,item:any){
 if(!item.metadata.valuable)throw new GameError('NOT_VALUABLE');
 const stack=await one(w.db,'SELECT * FROM inventory_stacks WHERE character_id=$1 AND item_id=$2',[owner,item.id]);
 if(!stack)throw new GameError('INSUFFICIENT_ITEMS');
 if(await one(w.db,'SELECT 1 FROM equipment_slots WHERE character_id=$1 AND item_id=$2',[owner,item.id]))throw new GameError('UNEQUIP_FIRST');
 if(await one(w.db,'SELECT 1 FROM home_vault_items WHERE deed_id=$1 AND item_id=$2',[deed,item.id]))throw new GameError('ALREADY_OWNED');
 await removeItem(w,owner,item.id,1); // rejects reserved stock
 await w.db.query('INSERT INTO home_vault_items(deed_id,item_id,condition_percent,metadata) VALUES($1,$2,$3,$4)',[deed,item.id,stack.condition_percent,stack.metadata]);
}
async function receive(w:World,recipient:string,row:any){
 if(await one(w.db,'SELECT 1 FROM inventory_stacks WHERE character_id=$1 AND item_id=$2',[recipient,row.item_id]))throw new GameError('ALREADY_OWNED');
 await addItem(w,recipient,row.item_id,1);
 await w.db.query('UPDATE inventory_stacks SET condition_percent=$3,metadata=$4 WHERE character_id=$1 AND item_id=$2',[recipient,row.item_id,row.condition_percent,row.metadata]);
}
export async function takeValuable(w:World,recipient:string,deed:string,itemId:string){
 const row=await one(w.db,'SELECT * FROM home_vault_items WHERE deed_id=$1 AND item_id=$2',[deed,itemId]);
 if(!row)throw new GameError('VAULT_ITEM_NOT_FOUND');
 await receive(w,recipient,row);
 await w.db.query('DELETE FROM home_vault_items WHERE deed_id=$1 AND item_id=$2',[deed,itemId]);
}
export function chooseValuable<T>(rows:T[],roll:number):T|undefined{
 return rows[Math.min(rows.length-1,Math.max(0,Math.floor(roll*rows.length)))];
}
export async function raidValuable(w:World,deed:string,recipient:string):Promise<string|undefined>{
 const rows=await all(w.db,`SELECT v.item_id,i.name FROM home_vault_items v JOIN items i ON i.id=v.item_id
 WHERE v.deed_id=$1 AND NOT EXISTS(SELECT 1 FROM inventory_stacks s WHERE s.character_id=$2 AND s.item_id=v.item_id)
 ORDER BY i.id`,[deed,recipient]);
 const chosen=chooseValuable(rows,w.rng());if(!chosen)return;
 await takeValuable(w,recipient,deed,chosen.item_id);return chosen.name;
}
export async function mugValuable(w:World,victim:string,recipient:string):Promise<string|undefined>{
 if(await one(w.db,"SELECT 1 FROM cooldowns WHERE character_id=$1 AND action_key='valuables.victim' AND available_at>now()",[victim]))return;
 const rows=await all(w.db,`SELECT s.*,i.name FROM inventory_stacks s JOIN items i ON i.id=s.item_id
 WHERE s.character_id=$1 AND i.metadata @> '{"valuable":true}'::jsonb
 AND NOT EXISTS(SELECT 1 FROM inventory_stacks r WHERE r.character_id=$2 AND r.item_id=s.item_id)
 ORDER BY s.item_id`,[victim,recipient]);
 const chosen=chooseValuable(rows,w.rng());if(!chosen)return;
 // A listing is not a safe: robbery cancels it and removes the actual item.
 await w.db.query("UPDATE player_trade_offers SET status='cancelled' WHERE seller_id=$1 AND item_id=$2 AND status='open'",[victim,chosen.item_id]);
 await removeItem(w,victim,chosen.item_id,1);
 await receive(w,recipient,chosen);
 await w.db.query(`INSERT INTO cooldowns(character_id,action_key,available_at) VALUES($1,'valuables.victim',now()+make_interval(secs=>$2::int))
 ON CONFLICT(character_id,action_key) DO UPDATE SET available_at=EXCLUDED.available_at`,[victim,w.config.npcVictimCooldownSeconds]);
 return chosen.name;
}
