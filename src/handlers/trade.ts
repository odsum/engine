import {renderCommandText} from '../command-text.ts';
import {all,one,emit,isOfficer,findPlayer,transfer,wallet,bank,addItem,removeItem,type Ctx,type Params} from '../core.ts';
import {findItem,licensed} from '../gear.ts';
import {GameError} from '../errors.ts';

async function marketHere(ctx:Ctx) {
  if(!await one(ctx.db,"SELECT 1 FROM businesses WHERE district_id=$1 AND business_key='street-market' AND status='open'",[ctx.character.district_id]))
    throw new GameError('MARKET_WRONG_DISTRICT');
}
async function stock(ctx:Ctx,key:string,listing=true) {
  const item=await findItem(ctx,ctx.character.world_id,key);
  const s=await one(ctx.db,'SELECT * FROM inventory_stacks WHERE character_id=$1 AND item_id=$2',[ctx.character.id,item.id]);
  if(!s||s.quantity<1)throw new GameError('INSUFFICIENT_ITEMS');
  // Licensed/contraband goods remain under existing shop and dealer rules.
  if(item.metadata.illegal||item.metadata.substance||item.metadata.growSeed)throw new GameError('NOT_SELLABLE');
  if(await one(ctx.db,'SELECT 1 FROM equipment_slots WHERE character_id=$1 AND item_id=$2',[ctx.character.id,item.id]))throw new GameError('UNEQUIP_FIRST');
  const reserved=await one(ctx.db,"SELECT quantity FROM player_trade_offers WHERE seller_id=$1 AND item_id=$2 AND status='open'",[ctx.character.id,item.id]);
  if(reserved&&(listing||s.quantity<=reserved.quantity))throw new GameError('ITEM_ON_SALE');
  return {item,s};
}
async function receive(ctx:Ctx,recipient:any,item:any,s:any) {
  if(item.metadata.licence&&(!await licensed(ctx,recipient.id)||await isOfficer(ctx,recipient.id)))throw new GameError('NOT_SELLABLE');
  if(recipient.level<(item.metadata.level??1))throw new GameError('LEVEL_TOO_LOW');
  if(item.metadata.slot&&await one(ctx.db,'SELECT 1 FROM inventory_stacks WHERE character_id=$1 AND item_id=$2',[recipient.id,item.id]))throw new GameError('ALREADY_OWNED');
  await addItem(ctx,recipient.id,item.id,1);
  if(item.metadata.slot)await ctx.db.query('UPDATE inventory_stacks SET condition_percent=$3,metadata=$4 WHERE character_id=$1 AND item_id=$2',[recipient.id,item.id,s.condition_percent,s.metadata]);
}
export async function gift(ctx:Ctx,p:Params) {
  const t=await findPlayer(ctx,p.target);
  await transfer(ctx,ctx.character.world_id,'trade.gift',wallet(ctx.character.id),wallet(t.id),p.amount);
  await emit(ctx,t,'trade.received',`🎁 ${ctx.character.name} gifted you ${p.amount} cash`);
  return {target:t.name,amount:p.amount};
}
export async function bankTransfer(ctx:Ctx,p:Params) {
  const t=await findPlayer(ctx,p.target);
  await transfer(ctx,ctx.character.world_id,'trade.transfer',bank(ctx.character.id),bank(t.id),p.amount);
  await emit(ctx,t,'trade.received',`🏦 ${ctx.character.name} transferred ${p.amount} to your bank`);
  return {target:t.name,amount:p.amount};
}
export async function giftItem(ctx:Ctx,p:Params) {
  const t=await findPlayer(ctx,p.target),{item,s}=await stock(ctx,p.item,false);
  await removeItem(ctx,ctx.character.id,item.id,1);
  await receive(ctx,t,item,s);
  await emit(ctx,t,'trade.received',`🎁 ${ctx.character.name} gave you ${item.name}`);
  return {target:t.name,item:item.name};
}
export async function list(ctx:Ctx,p:Params={}) {
  const c=ctx.character;
  const here=!!await one(ctx.db,"SELECT 1 FROM businesses WHERE district_id=$1 AND business_key='street-market' AND status='open'",[c.district_id]);
  const listings=await all(ctx.db,`SELECT o.code,i.name,i.item_key AS key,o.price_minor AS price,o.quantity,o.condition_percent AS condition,
    o.item_metadata->>'upgrade' AS upgrade, COALESCE(s.session_nick,s.name) AS seller,o.seller_id=$2 AS mine
    FROM player_trade_offers o JOIN characters s ON s.id=o.seller_id JOIN items i ON i.id=o.item_id
    JOIN inventory_stacks inv ON inv.character_id=o.seller_id AND inv.item_id=o.item_id
    WHERE o.city_id=$1 AND o.status='open' AND s.status<>'deleted' AND inv.quantity>=o.quantity
    ORDER BY o.created_at DESC LIMIT 100`,[c.city_id,c.id]);
  return {here,listings,page:Math.max(1,Math.min(9,p.page??1))};
}
export async function sell(ctx:Ctx,p:Params) {
  await marketHere(ctx);
  const c=ctx.character,{item,s}=await stock(ctx,p.item),quantity=p.quantity??1;
  if(quantity>s.quantity||item.metadata.slot&&quantity!==1)throw new GameError('INSUFFICIENT_ITEMS');
  const code=(await one(ctx.db,"SELECT next_display_code('trade',$1) AS code",[c.city_id])).code;
  if(!code)throw new GameError('MARKET_FULL');
  await ctx.db.query(`INSERT INTO player_trade_offers(world_id,city_id,seller_id,item_id,quantity,price_minor,code,condition_percent,item_metadata)
    VALUES($1,$2,$3,$4,$9,$5,$6,$7,$8)`,[c.world_id,c.city_id,c.id,item.id,p.price,code,s.condition_percent,s.metadata,quantity]);
  await emit(ctx,c,'market.listed',renderCommandText(`🛍️ Street Market #${code} · ${c.name} listed ${quantity}× ${item.name} (${s.condition_percent}%) for ${p.price} each · [[market]] buy ${code}`),'public');
  return {code,item:item.name,price:p.price,quantity,condition:s.condition_percent};
}
export async function cancel(ctx:Ctx,p:Params) {
  const found=await all(ctx.db,"SELECT id,city_id FROM player_trade_offers WHERE code=$1 AND seller_id=$2 AND status='open' ORDER BY (city_id=$3) DESC",[p.offer_id,ctx.character.id,ctx.character.city_id]);
  if(!found.length||found.length>1&&found[0].city_id!==ctx.character.city_id)throw new GameError('LISTING_NOT_FOUND');
  const row=await one(ctx.db,"UPDATE player_trade_offers SET status='cancelled' WHERE id=$1 RETURNING code",[found[0].id]);
  if(!row)throw new GameError('LISTING_NOT_FOUND');
  return {code:row.code};
}
// A quick buy is a catalogue item, not the listing display ID. Cheapest price wins;
 // identical prices select a random seller (bounded by the buyer's optional ceiling).
export async function quickBuy(ctx:Ctx,p:Params) {
  await marketHere(ctx);
  const item=await findItem(ctx,ctx.character.world_id,p.item);
  const offers=await all(ctx.db,`SELECT o.code,o.price_minor AS price FROM player_trade_offers o
    JOIN inventory_stacks s ON s.character_id=o.seller_id AND s.item_id=o.item_id
    JOIN characters c ON c.id=o.seller_id
    WHERE o.city_id=$1 AND o.item_id=$2 AND o.status='open' AND o.seller_id<>$3 AND c.status<>'deleted'
    AND s.quantity>=o.quantity AND o.price_minor<=$4 ORDER BY o.price_minor,o.code`,
    [ctx.character.city_id,item.id,ctx.character.id,p.max_price??1000000000]);
  if(!offers.length)throw new GameError('LISTING_NOT_FOUND');
  const cheapest=offers.filter(o=>o.price===offers[0].price);
  return buy(ctx,{offer_id:cheapest[Math.min(cheapest.length-1,Math.floor(ctx.rng()*cheapest.length))].code});
}
export async function buy(ctx:Ctx,p:Params) {
  await marketHere(ctx);
  const c=ctx.character;
  const o=await one(ctx.db,`SELECT o.*,COALESCE(s.session_nick,s.name) AS seller,s.status AS seller_status,s.city_id AS seller_city FROM player_trade_offers o JOIN characters s ON s.id=o.seller_id
    WHERE o.city_id=$1 AND o.code=$2 AND o.status='open' FOR UPDATE OF o`,[c.city_id,p.offer_id]);
  if(!o||o.seller_status==='deleted')throw new GameError('LISTING_NOT_FOUND');
  if(o.seller_id===c.id)throw new GameError('INVALID_ARGUMENT');
  const s=await one(ctx.db,'SELECT * FROM inventory_stacks WHERE character_id=$1 AND item_id=$2',[o.seller_id,o.item_id]);
  if(!s||s.quantity<o.quantity||s.condition_percent!==o.condition_percent||JSON.stringify(s.metadata)!==JSON.stringify(o.item_metadata))throw new GameError('LISTING_NOT_FOUND');
  const item=await one(ctx.db,'SELECT * FROM items WHERE id=$1',[o.item_id]);
  // Release reservation in the same locked transaction. Any failure rolls back the sale and debit.
  if(o.quantity>1)await ctx.db.query('UPDATE player_trade_offers SET quantity=quantity-1 WHERE id=$1',[o.id]);
  else await ctx.db.query("UPDATE player_trade_offers SET status='accepted',buyer_id=$2 WHERE id=$1",[o.id,c.id]);
  await removeItem(ctx,o.seller_id,item.id,1);
  await receive(ctx,c,item,s);
  await transfer(ctx,c.world_id,'market.purchase',wallet(c.id),wallet(o.seller_id),o.price_minor);
  await ctx.db.query('INSERT INTO market_purchases(offer_id,buyer_id,price_minor) VALUES($1,$2,$3)',[o.id,c.id,o.price_minor]);
  await emit(ctx,{...c,city_id:o.seller_city,id:o.seller_id},'trade.received',`💰 ${c.name} bought your ${item.name} for ${o.price_minor}`);
  return {code:o.code,item:item.name,price:o.price_minor,seller:o.seller,condition:s.condition_percent};
}
