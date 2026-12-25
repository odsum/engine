import { createHash } from 'node:crypto';
import type pg from 'pg';
import { transaction, type Db } from './db.ts';
import * as C from './content.ts';

// Stable IDs make seeding safe to run again.
export function stableId(...parts: string[]) {
  const h = createHash('sha256').update(parts.join('|')).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

async function insert(db: Db, table: string, row: Record<string, unknown>) {
  const keys = Object.keys(row);
  await db.query(`INSERT INTO ${table}(${keys}) VALUES (${keys.map((_, i) => `$${i + 1}`)}) ON CONFLICT DO NOTHING`,
    Object.values(row));
}

// A world can hold several cities. Items and jobs are shared; places, people and missions belong to one city.
export async function seed(pool: pg.Pool, worldSlug = 'main', citySlug = C.CITY.slug, cityName = C.CITY.name): Promise<string> {
  const world = stableId('world', worldSlug), city = stableId(world, citySlug);
  const first = citySlug === C.CITY.slug; // the default city keeps its original IDs
  const scope = first ? world : city;
  const district = (s: string) => stableId(city, 'district', s);
  const business = (s: string) => stableId(city, 'business', s);
  const item = (s: string) => stableId(world, 'item', s);
  const job = (s: string) => stableId(world, 'job', s);
  const dept = stableId(city, 'police');

  await transaction(pool, async (db) => {
    await insert(db, 'worlds', { id: world, slug: worldSlug, name: worldSlug });
    await insert(db, 'cities', { id: city, world_id: world, slug: citySlug, name: cityName });
    for (const d of C.DISTRICTS)
      await insert(db, 'districts', { id: district(d.slug), world_id: world, city_id: city, slug: d.slug, name: d.name, security_rating: d.security });
    for (const i of C.ITEMS)
      await insert(db, 'items', { id: item(i.key), world_id: world, item_key: i.key, name: i.name, category: 'goods', base_value_minor: i.price, metadata: i.meta, max_stack: 'slot' in i.meta ? 1 : 999 });
    for (const b of C.BUSINESSES) {
      await insert(db, 'businesses', { id: business(b.key), world_id: world, city_id: city, district_id: district(b.district), business_key: b.key, name: b.name, business_type: b.key });
      for (const key of b.sells)
        await insert(db, 'business_inventory', { business_id: business(b.key), item_id: item(key), quantity: 20, unit_price_minor: C.ITEMS.find((i) => i.key === key)!.price });
    }
    await insert(db, 'bank_locations', { id: stableId(city, 'vault'), world_id: world, city_id: city, business_id: business('bank'), name: 'First Vale Bank', difficulty: 50, min_reward_minor: 600, max_reward_minor: 1500 });
    await insert(db, 'police_departments', { id: dept, world_id: world, city_id: city, name: 'Vale PD' });
    for (const j of C.JOBS)
      await insert(db, 'job_definitions', { id: job(j.key), world_id: world, job_key: j.key, title: j.title, career_type: j.type, base_pay_minor: j.pay, min_level: j.level });
    for (const m of C.MISSIONS)
      await insert(db, 'hustle_templates', { id: stableId(scope, 'mission', m.key), world_id: world, template_key: first ? m.key : `${m.key}@${citySlug}`, title_template: m.title,
        description_template: m.item ? `${m.boss} needs ${m.quantity} ${m.item}` : `${m.boss} needs a hand`, mission_type: m.item ? 'buy_deliver' : 'errand', item_id: m.item ? item(m.item) : null,
        min_quantity: m.quantity, max_quantity: m.quantity, base_reward_minor: m.reward, xp_reward: m.xp, reputation_reward: m.rep,
        recommended_level: m.level, time_limit_seconds: m.minutes * 60, config: { boss: m.boss, to: business(m.to), heat: m.heat, ...('skill' in m ? { skill: m.skill } : {}) } });
    for (const n of C.NPCS) {
      const account = stableId(scope, 'npc-account', n.name), character = stableId(scope, 'npc', n.name);
      await insert(db, 'player_accounts', { id: account, global_player_code: `NPC${account.slice(0, 8)}${account.slice(-8)}`, is_npc: true });
      await insert(db, 'characters', { id: character, account_id: account, world_id: world, city_id: city, district_id: district(n.district), name: n.name, level: n.level });
      if (n.job) await insert(db, 'employment_records', { id: stableId(character, 'job'), character_id: character, job_id: job(n.job) });
      if ('weapon' in n && n.weapon) {
        await db.query(`INSERT INTO inventory_stacks(character_id, item_id, quantity) VALUES ($1,$2,1) ON CONFLICT DO NOTHING`, [character, item(n.weapon)]);
        await db.query(`INSERT INTO equipment_slots VALUES ($1,'weapon',$2) ON CONFLICT DO NOTHING`, [character, item(n.weapon)]);
      }
      if (n.role === 'police') await insert(db, 'police_officers', { id: stableId(character, 'badge'), department_id: dept, character_id: character });
    }
  });
  return world;
}
