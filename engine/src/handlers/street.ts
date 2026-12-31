// The drug dealer's trade: street prices, selling and the stash.
import {territorySale} from '../territory.ts';
import { GameError } from '../errors.ts';
import { one, all, emit, transfer, wallet, system, addItem, removeItem, grantXp, isDealer, isOfficer, type Ctx, type Params } from '../core.ts';
import { findItem, carriedSubstances } from '../gear.ts';
import { recordCrime } from './crime.ts';
import { getSkill, learn, tradeBonus } from '../skills.ts';

const enabled = (ctx: Ctx) => { if (!ctx.config.substancesEnabled) throw new GameError('SUBSTANCES_OFF'); };

export async function prices(ctx: Ctx) {
  enabled(ctx);
  return { prices: await all(ctx.db,
    `SELECT d.name AS district, i.name AS item, m.price, m.demand_left AS demand FROM market_prices m
     JOIN districts d ON d.id=m.district_id JOIN items i ON i.id=m.item_id
     WHERE d.city_id=$1 ORDER BY (d.id=$2) DESC, d.name, i.name`, [ctx.character.city_id, ctx.character.district_id]) };
}

export async function deal(ctx: Ctx, p: Params) {
  enabled(ctx);
  const c = ctx.character, quantity = p.quantity ?? 1;
  if (await isOfficer(ctx,c.id)) throw new GameError('FORBIDDEN');
  const item = await findItem(ctx, c.world_id, String(p.item).trim().toLowerCase()==='weed'?'greenleaf':p.item);
  const m = await one(ctx.db, `SELECT m.price, m.demand_left, d.security_rating AS security FROM market_prices m
    JOIN districts d ON d.id=m.district_id WHERE m.district_id=$1 AND m.item_id=$2 FOR UPDATE OF m`, [c.district_id, item.id]);
  if (!m) throw new GameError('NO_BUYERS');
  if (m.demand_left < quantity) throw new GameError('NO_BUYERS', { demand: m.demand_left });
  await removeItem(ctx, c.id, item.id, quantity);
  await ctx.db.query('UPDATE market_prices SET demand_left=demand_left-$3 WHERE district_id=$1 AND item_id=$2',
    [c.district_id, item.id, quantity]);
  const trade=await getSkill(ctx,'street_trade'),bonus=tradeBonus(trade.level)+(await isDealer(ctx,c.id)?ctx.config.dealerTradeBonusPercent:0);
  await territorySale(ctx);
  const total = Math.floor(m.price * quantity * (100+bonus)/100);
  await transfer(ctx, c.world_id, 'street.sale', system('street_buyers'), wallet(c.id), total);
  // Tighter security means more heat and a better chance of a police case.
  await recordCrime(ctx, c, 'other', 'success', 4 + Math.floor(m.security / 20), ctx.rng() < m.security / 200);
  const xp = await grantXp(ctx, c.id, 5 * quantity);
  const skill=await learn(ctx,'street_trade',5*quantity);
  return { item: item.name, quantity, total, skill, bonus, ...xp };
}

// The stash is in The Back Room. Searches and arrests cannot reach it.
async function atStash(ctx: Ctx) {
  const here = await one(ctx.db, `SELECT 1 FROM businesses WHERE district_id=$1 AND business_key='backroom'`, [ctx.character.district_id]);
  if (!here) throw new GameError('NO_STASH_HERE');
}

export async function stash(ctx: Ctx) {
  return { items: await all(ctx.db, `SELECT i.name, s.quantity FROM stashes s JOIN items i ON i.id=s.item_id
    WHERE s.character_id=$1 ORDER BY i.name`, [ctx.character.id]) };
}

export async function put(ctx: Ctx, p: Params) {
  const c = ctx.character, quantity = p.quantity ?? 1;
  if (!(await isDealer(ctx,c.id))) throw new GameError('DEALERS_ONLY');
  await atStash(ctx);
  const item = await findItem(ctx, c.world_id, p.item);
  if (!item.metadata.substance) throw new GameError('NOT_USABLE');
  const used = (await one(ctx.db, 'SELECT COALESCE(SUM(quantity),0)::int AS n FROM stashes WHERE character_id=$1', [c.id])).n;
  if (used + quantity > ctx.config.stashLimit) throw new GameError('INVENTORY_FULL');
  await removeItem(ctx, c.id, item.id, quantity);
  await ctx.db.query(`INSERT INTO stashes VALUES ($1,$2,$3)
    ON CONFLICT (character_id, item_id) DO UPDATE SET quantity=stashes.quantity+$3`, [c.id, item.id, quantity]);
  await emit(ctx, c, 'stash.stored', `📦 Stashed ${quantity}× ${item.name}`);
  return { item: item.name, quantity };
}

export async function take(ctx: Ctx, p: Params) {
  const c = ctx.character, quantity = p.quantity ?? 1;
  await atStash(ctx);
  const item = await findItem(ctx, c.world_id, p.item);
  const s = await one(ctx.db, 'SELECT quantity FROM stashes WHERE character_id=$1 AND item_id=$2', [c.id, item.id]);
  if (!s || s.quantity < quantity) throw new GameError('INSUFFICIENT_ITEMS', { required: quantity, held: s?.quantity ?? 0 });
  if ((await carriedSubstances(ctx, c.id)) + quantity > ctx.config.carryLimit) throw new GameError('INVENTORY_FULL');
  await ctx.db.query(s.quantity === quantity ? 'DELETE FROM stashes WHERE character_id=$1 AND item_id=$2 AND quantity=$3'
    : 'UPDATE stashes SET quantity=quantity-$3 WHERE character_id=$1 AND item_id=$2', [c.id, item.id, quantity]);
  await addItem(ctx, c.id, item.id, quantity);
  return { item: item.name, quantity };
}
