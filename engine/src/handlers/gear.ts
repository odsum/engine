import {assetStock,storeValuable,takeValuable,settleCarried,combatCount,combatLimit} from '../valuables.ts';
import { GameError } from '../errors.ts';
import { one, all, audit, emit, stars, transfer, wallet, system, type Ctx, type Params } from '../core.ts';
import { UPGRADES, findItem, licensed, gear as stats } from '../gear.ts';

const owned = async (ctx: Ctx, name: string) => {
  const item = await findItem(ctx, ctx.character.world_id, name);
  if (!item.metadata.slot) throw new GameError('NOT_EQUIPMENT');
  const s = await one(ctx.db, 'SELECT * FROM inventory_stacks WHERE character_id=$1 AND item_id=$2', [ctx.character.id, item.id]);
  if (!s) throw new GameError('INSUFFICIENT_ITEMS', { required: 1, held: 0 });
  if(await one(ctx.db,"SELECT 1 FROM player_trade_offers WHERE seller_id=$1 AND item_id=$2 AND status='open'",[ctx.character.id,item.id]))throw new GameError('ITEM_ON_SALE');
  return { item, stack: s };
};

export async function list(ctx: Ctx) {
  const items = await all(ctx.db,
    `SELECT i.item_key AS key,i.name,i.shortcut AS code, i.metadata->>'slot' AS slot, i.metadata->>'rarity' AS rarity,i.metadata->>'kit' AS kit,s.condition_percent AS condition, s.metadata->>'upgrade' AS upgrade,
       q.item_id IS NOT NULL AS equipped FROM inventory_stacks s JOIN items i ON i.id=s.item_id
     LEFT JOIN equipment_slots q ON q.character_id=s.character_id AND q.item_id=s.item_id
     WHERE s.character_id=$1 AND i.metadata ? 'slot' ORDER BY i.name`, [ctx.character.id]);
  const {attack,defence,kits,payBonus,trainingBonus}=await stats(ctx,ctx.character.id);
  return { items, licence: await licensed(ctx, ctx.character.id),attack,defence,kits,payBonus,trainingBonus,maxHealth:ctx.character.max_health };
}

export async function equip(ctx: Ctx, p: Params) {
  const item=await findItem(ctx,ctx.character.world_id,p.item),owner=ctx.character.id;
  const slot=item.metadata.slot;
  if(!slot)throw new GameError('NOT_EQUIPMENT');
  const old=await one(ctx.db,`SELECT i.* FROM equipment_slots q JOIN items i ON i.id=q.item_id WHERE q.character_id=$1 AND q.slot=$2 AND q.item_id<>$3`,[owner,slot,item.id]);
  const source=await assetStock(ctx,owner,item.id);
  if(!source)throw new GameError('INSUFFICIENT_ITEMS');
  const combat=['weapon','armour'].includes(slot);
  const replaceCombat=!!(combat&&source.deed_id&&await combatCount(ctx,owner,slot)>=await combatLimit(ctx,owner));
  if(replaceCombat&&!old)throw new GameError('COMBAT_BAG_FULL',{slot});
  if(source.deed_id)await takeValuable(ctx,owner,source.deed_id,item.id);
  const {stack}=await owned(ctx,p.item);
  if(stack.condition_percent<=0)throw new GameError('GEAR_BROKEN');
  if(ctx.character.level<(item.metadata.level??1))throw new GameError('LEVEL_TOO_LOW',{required:item.metadata.level});
  await ctx.db.query(`INSERT INTO equipment_slots VALUES ($1,$2,$3) ON CONFLICT (character_id, slot) DO UPDATE SET item_id=EXCLUDED.item_id`,
    [owner,slot,item.id]);
  if(replaceCombat)await storeValuable(ctx,owner,source.deed_id,old);
  await settleCarried(ctx,owner,true);
  const stored=!!(old&&(await assetStock(ctx,owner,old.id))?.deed_id);
  if(item.metadata.valuable){
    const allowed=await ctx.db.query(`INSERT INTO cooldowns(character_id,action_key,available_at)
      VALUES($1,'news.luxury',now()+interval '1 hour') ON CONFLICT(character_id,action_key)
      DO UPDATE SET available_at=EXCLUDED.available_at WHERE cooldowns.available_at<=now() RETURNING action_key`,[ctx.character.id]);
    if(allowed.rowCount)await emit(ctx,ctx.character,'city.luxury.sighting',`💎 Word on the street: ${ctx.character.name} was spotted wearing ${item.name}.`,'public');
  }
  return { item: item.name,swapped:old?.name,stored };
}

export async function unequip(ctx: Ctx, p: Params) {
  const arg=String(p.slot).toLowerCase().replace(/^#/,'');
  const r=await one(ctx.db,`DELETE FROM equipment_slots q USING items i WHERE q.character_id=$1 AND q.item_id=i.id
    AND (q.slot=CASE WHEN $2='armor' THEN 'armour' ELSE $2 END OR i.item_key=$2 OR lower(i.name)=$2 OR i.shortcut::text=$2) RETURNING q.slot,i.name AS item,i.id,i.metadata`,[ctx.character.id,arg]);
  if(!r)throw new GameError('NOT_EQUIPMENT');
  await settleCarried(ctx,ctx.character.id,true);
  return {slot:r.slot,item:r.item,stored:!!((await assetStock(ctx,ctx.character.id,r.id))?.deed_id)};
}

export async function repair(ctx: Ctx, p: Params) {
  const c = ctx.character, { item, stack } = await owned(ctx, p.item);
  const cost = Math.ceil(item.base_value_minor * 0.3 * (100 - stack.condition_percent) / 100);
  await transfer(ctx, c.world_id, 'gear.repair', wallet(c.id), system('fees'), cost);
  await ctx.db.query('UPDATE inventory_stacks SET condition_percent=100 WHERE id=$1', [stack.id]);
  return { item: item.name, cost };
}

export async function upgrade(ctx: Ctx, p: Params) {
  const c = ctx.character, key = p.upgrade.toLowerCase(), up = UPGRADES[key];
  if (!up) throw new GameError('UNKNOWN_UPGRADE');
  const { item, stack } = await owned(ctx, p.item);
  if (up.slot && up.slot !== item.metadata.slot) throw new GameError('UNKNOWN_UPGRADE');
  if(item.metadata.valuable)throw new GameError('UNKNOWN_UPGRADE');
  if (stack.metadata.upgrade) throw new GameError('ALREADY_UPGRADED');
  await transfer(ctx, c.world_id, 'gear.upgrade', wallet(c.id), system('fees'), up.cost);
  await ctx.db.query(`UPDATE inventory_stacks SET metadata=jsonb_build_object('upgrade',$2::text) WHERE id=$1`, [stack.id, key]);
  return { item: item.name, upgrade: key, cost: up.cost };
}

export async function licence(ctx: Ctx) {
  const c = ctx.character;
  const atStation = await one(ctx.db, `SELECT 1 FROM districts WHERE id=$1 AND slug='downtown'`, [c.district_id]);
  if (!atStation) throw new GameError('NO_STATION_HERE');
  if (c.level < 4) throw new GameError('LEVEL_TOO_LOW', { required: 4 });
  if (await stars(ctx, c.id)) throw new GameError('WANTED');
  if (await licensed(ctx, c.id)) throw new GameError('ALREADY_COMPLETED');
  await transfer(ctx, c.world_id, 'licence.fee', wallet(c.id), system('fees'), ctx.config.licenceCost);
  await ctx.db.query(`INSERT INTO licences(character_id, status) VALUES ($1,'active')
    ON CONFLICT (character_id) DO UPDATE SET status='active', issued_at=now(), revoked_at=NULL`, [c.id]);
  await audit(ctx, c, 'licence.issued');
  return { cost: ctx.config.licenceCost };
}
