import {ambition,crewSql,recoveringSql} from "../ambitions.ts";
import { relationship } from '../relationships.ts';
import { jailStatus } from '../sentencing.ts';
import { hospitalStatus } from '../hospital.ts';
// Profile, travel, shops, bank.
import { receiveValuable,requireValuableSpace,assetStock,removeAsset,requireCombatSpace } from '../valuables.ts';
import { requiredXp } from '../config.ts';
import { GameError } from '../errors.ts';
import { findItem, effect, carriedSubstances, settleEffects } from '../gear.ts';
import { isDealer, isOfficer, one, all, emit, balance, transfer, wallet, bank, stars, addItem, removeItem, type Ctx, type Params } from '../core.ts';

export async function profile(ctx: Ctx) {
  const c = ctx.character, w = c.world_id;
  const job = await one(ctx.db, `SELECT j.title FROM employment_records e JOIN job_definitions j ON j.id=e.job_id
    WHERE e.character_id=$1 AND e.status='active'`, [c.id]);
  const crew = await one(ctx.db, `SELECT o.name FROM organization_members m JOIN organizations o ON o.id=m.organization_id
    WHERE m.character_id=$1 AND m.status='active'`, [c.id]);
  const hp=await one(ctx.db,`SELECT effective_health(c.health,c.max_health,e.energy_peak,e.energy_started_at,e.ends_at) AS health
    FROM characters c LEFT JOIN active_effects e ON e.character_id=c.id WHERE c.id=$1`,[c.id]);
  return {
    cityName:(await one(ctx.db,'SELECT COALESCE(display_alias,name) AS name FROM cities WHERE id=$1',[c.city_id])).name, name: c.name, level: c.level, experience: c.experience, nextLevelAt: requiredXp(c.level, ctx.config),
    reputation: c.reputation, health: hp.health, maxHealth:c.max_health, bonusHealth:Math.max(0,hp.health-c.max_health), status: c.status, wanted: await stars(ctx, c.id),
    job: job?.title ?? null, crew: crew?.name ?? null,
    ...(c.status==='jailed'?{jail:await jailStatus(ctx,c.id)}:{}),
    ...(c.status==='hospitalized'?{hospital:await hospitalStatus(ctx,c.id)}:{}),
    wallet: await balance(ctx, w, wallet(c.id)), bank: await balance(ctx, w, bank(c.id)),
  };
}

export async function inventory(ctx: Ctx) {
  return { items: await all(ctx.db, `SELECT i.item_key AS key, i.name,i.shortcut AS code, s.quantity,s.condition_percent AS condition,s.metadata->>'upgrade' AS upgrade, i.metadata @> '{"valuable":true}'::jsonb AS valuable,i.metadata->>'slot' AS slot,
    EXISTS(SELECT 1 FROM equipment_slots q WHERE q.character_id=s.character_id AND q.item_id=s.item_id) AS equipped, o.code AS "saleCode",o.price_minor AS "salePrice",o.quantity AS "saleQuantity" FROM inventory_stacks s
    JOIN items i ON i.id=s.item_id LEFT JOIN player_trade_offers o ON o.item_id=s.item_id AND o.seller_id=s.character_id AND o.status='open' WHERE s.character_id=$1 ORDER BY i.name`, [ctx.character.id]) };
}

export async function map(ctx: Ctx) {
  const city = await one(ctx.db, 'SELECT COALESCE(display_alias,name) AS name FROM cities WHERE id=$1', [ctx.character.city_id]);
  return { city: city.name, districts: await all(ctx.db,
    `SELECT d.slug, d.name, d.id=$2 AS here, COALESCE(string_agg(b.name, ', ' ORDER BY b.name),'') AS places
     FROM districts d LEFT JOIN businesses b ON b.district_id=d.id WHERE d.city_id=$1
     GROUP BY d.id ORDER BY d.name`, [ctx.character.city_id, ctx.character.district_id]) };
}

export async function look(ctx: Ctx) {
  const c = ctx.character;
  const district = await one(ctx.db, 'SELECT name, slug FROM districts WHERE id=$1', [c.district_id]);
  const places = await all(ctx.db, 'SELECT name FROM businesses WHERE district_id=$1 ORDER BY name', [c.district_id]);
  const people = await all(ctx.db,
    `SELECT COALESCE(c.session_nick,c.name) AS name,c.level,a.is_npc,(c.id=$2) AS self,(SELECT provider_user_id FROM platform_identities pi WHERE pi.account_id=c.account_id AND pi.provider='stumblechat' LIMIT 1) AS username,c.id AS resident_id,j.job_key,CASE WHEN a.is_npc THEN ${crewSql} END AS crew,CASE WHEN a.is_npc THEN ${recoveringSql} END AS recovering,j.title,c.npc_role,c.npc_art_key,CASE WHEN a.is_npc THEN EXISTS(SELECT 1 FROM property_deeds d WHERE d.character_id=c.id AND d.city_id=c.city_id AND d.is_home) END AS npc_home,COALESCE(r.affinity,0) AS affinity FROM characters c JOIN player_accounts a ON a.id=c.account_id
     LEFT JOIN employment_records e ON e.character_id=c.id AND e.status='active'
     LEFT JOIN job_definitions j ON j.id=e.job_id
     LEFT JOIN npc_relationships r ON r.npc_character_id=c.id AND r.other_character_id=$2
     WHERE c.district_id=$1 AND (c.id=$2 OR c.status='active') AND a.status='active' ORDER BY (c.id=$2) DESC,a.is_npc,c.level DESC,c.name LIMIT 100`, [c.district_id, c.id]);
  return { district: district.name, districtSlug: district.slug, places: places.map((p) => p.name), people:people.map(({affinity,resident_id,job_key,crew,recovering,...p})=>({...p,ambition:p.is_npc?ambition({...p,id:resident_id,job_key,crew,recovering}):undefined,relationship:p.is_npc?relationship(affinity):undefined})) };
}

export async function travel(ctx: Ctx, p: Params) {
  const c = ctx.character;
  const d = await one(ctx.db, `SELECT id, name, slug FROM districts WHERE city_id=$1 AND (lower(slug)=lower($2) OR lower(name)=lower($2))`,
    [c.city_id, p.district]);
  if (!d) throw new GameError('UNKNOWN_PLACE');
  if (d.id === c.district_id) throw new GameError('ALREADY_THERE');
  await ctx.db.query('UPDATE characters SET district_id=$2, updated_at=now() WHERE id=$1', [c.id, d.id]);
  await emit(ctx, c, 'character.travelled', `🚶 You arrived at ${d.name}`);
  return { district: d.name, districtSlug: d.slug };
}

export async function shop(ctx: Ctx) {
  return { goods: await all(ctx.db,
    `SELECT b.name AS shop, b.business_key AS "shopKey", i.item_key AS key, i.name, bi.unit_price_minor AS price, bi.quantity AS stock
     FROM businesses b JOIN business_inventory bi ON bi.business_id=b.id JOIN items i ON i.id=bi.item_id
     WHERE b.district_id=$1 AND b.status='open' AND bi.unit_price_minor>0 ORDER BY b.name, i.name`,
    [ctx.character.district_id]) };
}

async function offer(ctx: Ctx, key: string) {
  const o = await one(ctx.db,
    `SELECT b.id AS business_id, b.business_key AS "shopKey", i.id AS item_id, i.item_key AS key, i.name, bi.unit_price_minor AS price, bi.quantity AS stock
     FROM businesses b JOIN business_inventory bi ON bi.business_id=b.id JOIN items i ON i.id=bi.item_id
     WHERE b.district_id=$1 AND b.status='open' AND bi.unit_price_minor>0 AND (i.item_key=lower($2) OR lower(i.name)=lower($2))
     ORDER BY (bi.quantity>0) DESC, bi.unit_price_minor LIMIT 1`, [ctx.character.district_id, key]);
  if (!o) throw new GameError('ITEM_NOT_FOUND');
  return o;
}

export async function buy(ctx: Ctx, p: Params) {
  const c = ctx.character, quantity = p.quantity ?? 1, o = await offer(ctx, p.item);
  const item = await findItem(ctx, c.world_id, o.name),m=item.metadata;
  const destination=m.valuable?await requireValuableSpace(ctx,c.id,item.id):null;
  if(m.valuable&&quantity!==1)throw new GameError('ALREADY_OWNED');

  if ((m.substance || m.growSeed) && !ctx.config.substancesEnabled) throw new GameError('SUBSTANCES_OFF');
  if ((m.illegal || m.licence) && (await isOfficer(ctx, c.id))) throw new GameError('OFFICERS_CANNOT');
  if(m.growSeed&&await isOfficer(ctx,c.id))throw new GameError('FORBIDDEN');
  if(m.vehicle)throw new GameError('NOT_USABLE');
  if (c.level < (m.level ?? 1)) throw new GameError('LEVEL_TOO_LOW', { required: m.level });
  if (m.slot && quantity + ((await assetStock(ctx,c.id,o.item_id))?.quantity ?? 0) > 1)
    throw new GameError('ALREADY_OWNED');
  if (m.substance && (await carriedSubstances(ctx, c.id)) + quantity > ctx.config.carryLimit) throw new GameError('INVENTORY_FULL');
  await requireCombatSpace(ctx,c.id,item);
  if (o.stock < quantity) throw new GameError('OUT_OF_STOCK', { stock: o.stock });
  const cost = o.price * quantity;
  await transfer(ctx, c.world_id, 'shop.buy', wallet(c.id), { kind: 'business', key: o.business_id }, cost);
  await ctx.db.query('UPDATE business_inventory SET quantity=quantity-$3 WHERE business_id=$1 AND item_id=$2',
    [o.business_id, o.item_id, quantity]);
  if(m.valuable)await receiveValuable(ctx,c.id,item,{condition_percent:100,metadata:{}});
  else await addItem(ctx, c.id, o.item_id, quantity);
  return { item: o.name, key: o.key, shopKey: o.shopKey, quantity, cost, stored:!!destination };
}

export async function sell(ctx: Ctx, p: Params) {
  const c = ctx.character, quantity = p.quantity ?? 1, o = await offer(ctx, p.item);
  const item = await findItem(ctx, c.world_id, o.name);
  if (item.metadata.illegal) throw new GameError('NOT_SELLABLE');
  if(await one(ctx.db,'SELECT 1 FROM equipment_slots WHERE character_id=$1 AND item_id=$2',[c.id,item.id]))throw new GameError('UNEQUIP_FIRST');
  // Worn equipment is worth less.
  const source=await assetStock(ctx,c.id,o.item_id);if(!source)throw new GameError('INSUFFICIENT_ITEMS');
  const condition=source.condition_percent;
  const paid = Math.floor((o.price / 2) * (condition / 100)) * quantity;
  await removeAsset(ctx,c.id,o.item_id,source,quantity);
  await ctx.db.query('UPDATE business_inventory SET quantity=quantity+$3 WHERE business_id=$1 AND item_id=$2',
    [o.business_id, o.item_id, quantity]);
  await transfer(ctx, c.world_id, 'shop.sell', { kind: 'business', key: o.business_id }, wallet(c.id), paid);
  return { item: o.name, key: o.key, shopKey: o.shopKey, quantity, paid };
}

export async function use(ctx: Ctx, p: Params) {
  const c = ctx.character, i = await findItem(ctx, c.world_id, p.item);
  if(await one(ctx.db,`SELECT 1 FROM player_trade_offers t JOIN inventory_stacks s ON s.character_id=t.seller_id AND s.item_id=t.item_id WHERE t.seller_id=$1 AND t.item_id=$2 AND t.status='open' AND s.quantity<=t.quantity`,[c.id,i.id]))throw new GameError('ITEM_ON_SALE');
  if(i.metadata.energyDrink){
    await settleEffects(ctx,c.world_id);
    if((await effect(ctx,c.id))?.blocked)throw new GameError('EFFECT_ACTIVE');
    const seconds=Math.max(1,Math.min(3600,Math.floor(Number(i.metadata.boostSeconds)||90)));
    const health=await one(ctx.db,'SELECT health,max_health FROM characters WHERE id=$1',[c.id]);
    const peak=Math.max(1,Math.floor(health.max_health*.2));
    // Energy restores some missing health, then grants a reserve up to 120%.
    const gained=Math.max(0,Math.min(health.max_health+peak-health.health,peak));
    if(!gained)throw new GameError('ALREADY_HEALTHY');
    await removeItem(ctx,c.id,i.id,1);
    const result=await one(ctx.db,'UPDATE characters SET health=health+$2 WHERE id=$1 RETURNING health',[c.id,gained]);
    await ctx.db.query(`INSERT INTO active_effects(character_id,item_key,ends_at,blocked_until,drawback_applied,health_crash,energy_started_at,energy_peak)
    VALUES($1,$2,statement_timestamp()+make_interval(secs=>$3::int),statement_timestamp()+make_interval(secs=>$3::int),false,0,statement_timestamp(),$4)
    ON CONFLICT(character_id) DO UPDATE SET item_key=EXCLUDED.item_key,ends_at=EXCLUDED.ends_at,blocked_until=EXCLUDED.blocked_until,drawback_applied=false,health_crash=0,energy_started_at=EXCLUDED.energy_started_at,energy_peak=EXCLUDED.energy_peak`,[c.id,i.item_key,seconds,Math.max(1,result.health-health.max_health)]);
    return {item:i.name,key:i.item_key,health:result.health,energy:{gained,seconds,bonus:Math.max(0,result.health-health.max_health),crash:0}};
  }
  if (i.metadata.substance) {
    if (!ctx.config.substancesEnabled) throw new GameError('SUBSTANCES_OFF');
    if (i.metadata.illegal && (await isOfficer(ctx, c.id))) throw new GameError('OFFICERS_CANNOT');
    await settleEffects(ctx, c.world_id);
    if ((await effect(ctx, c.id))?.blocked) throw new GameError('EFFECT_ACTIVE');
    await removeItem(ctx, c.id, i.id, 1);
    const boost = i.item_key === 'bluecaps' ? 0 : ctx.config.effectSeconds;
    const after = i.item_key === 'bluecaps' ? 600 : i.item_key === 'neon' ? 0 : ctx.config.comedownSeconds;
    await ctx.db.query(
      `INSERT INTO active_effects(character_id, item_key, ends_at, blocked_until)
       VALUES ($1,$2, clock_timestamp()+make_interval(secs => $3), clock_timestamp()+make_interval(secs => $4))
       ON CONFLICT (character_id) DO UPDATE SET item_key=EXCLUDED.item_key, ends_at=EXCLUDED.ends_at,
         blocked_until=EXCLUDED.blocked_until, drawback_applied=false,health_crash=0,energy_started_at=NULL,energy_peak=0`, [c.id, i.item_key, boost, boost + after]);
  } else {
    if (!i.metadata.heal) throw new GameError('NOT_USABLE');
    await removeItem(ctx, c.id, i.id, 1);
  }
  const heal = i.item_key === 'bluecaps' ? 25 : (i.metadata.heal ?? 0);
  const r = await one(ctx.db, 'UPDATE characters SET health=GREATEST(health,LEAST(max_health, health+$2)) WHERE id=$1 RETURNING health', [c.id, heal]);
  return { item: i.name, key: i.item_key, health: r.health };
}

async function move(ctx: Ctx, amount: number, into: boolean) {
  const c = ctx.character, w = c.world_id;
  await transfer(ctx, w, into ? 'bank.deposit' : 'bank.withdraw',
    into ? wallet(c.id) : bank(c.id), into ? bank(c.id) : wallet(c.id), amount);
  return { amount, wallet: await balance(ctx, w, wallet(c.id)), bank: await balance(ctx, w, bank(c.id)) };
}
export const deposit = (ctx: Ctx, p: Params) => move(ctx, p.amount, true);
export const withdraw = (ctx: Ctx, p: Params) => move(ctx, p.amount, false);
