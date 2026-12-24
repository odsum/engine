// The world's heartbeat: run every 30 to 60 seconds. Safe to run again at any time.
import type pg from 'pg';
import { transaction } from './db.ts';
import { lockWorld, type Options } from './engine.ts';
import { DEFAULTS } from './config.ts';
import { all, one, between, emit, type World, type Character } from './core.ts';
import { recordCrime, jail } from './handlers/crime.ts';
import { NPCS } from './content.ts';
import { settleEffects } from './gear.ts';

export async function tick(pool: pg.Pool, worldId: string, options: Options = {}) {
  return transaction(pool, async (db) => {
    await lockWorld(db, worldId);
    const world = await one(db, 'SELECT config FROM worlds WHERE id=$1', [worldId]);
    const w: World = { db, config: { ...DEFAULTS, ...world.config }, rng: options.rng ?? Math.random, requestId: null as any };

    await db.query(`UPDATE hustle_missions SET status = CASE WHEN status='available' THEN 'expired' ELSE 'failed' END
      WHERE world_id=$1 AND ((status='available' AND expires_at<=clock_timestamp())
        OR (status IN ('accepted','in_progress') AND deadline_at<=clock_timestamp()))`, [worldId]);

    // Keep each boss stocked with offers.
    await db.query(
      `INSERT INTO hustle_missions(template_id, world_id, city_id, target_business_id, item_id, required_quantity,
         reward_minor, xp_reward, reputation_reward, expires_at)
       SELECT t.id, t.world_id, b.city_id, b.id, t.item_id, t.min_quantity, t.base_reward_minor, t.xp_reward,
         t.reputation_reward, now() + interval '1 hour'
       FROM hustle_templates t JOIN businesses b ON b.id=(t.config->>'to')::uuid
       CROSS JOIN LATERAL generate_series(1, GREATEST(0, $2 - (SELECT count(*) FROM hustle_missions m
         WHERE m.template_id=t.id AND m.status='available'))::int)
       WHERE t.world_id=$1 AND t.active`, [worldId, w.config.missionsPerTemplate]);

    // Jail releases.
    const freed: Character[] = await all(db,
      `WITH done AS (UPDATE jail_records j SET status='released', released_at=now() FROM characters c
         WHERE c.id=j.character_id AND c.world_id=$1 AND j.status='incarcerated' AND j.release_at<=now() RETURNING c.id)
       UPDATE characters SET status='active' WHERE id IN (SELECT id FROM done) RETURNING *`, [worldId]);
    for (const c of freed) await emit(w, c, 'police.released', '🔓 You are out of jail');

    await settleEffects(w, worldId);
    await db.query(`UPDATE characters c SET health=LEAST(max_health, health+5) FROM active_effects e
      WHERE e.character_id=c.id AND c.world_id=$1 AND e.item_key='greenleaf' AND e.ends_at>clock_timestamp()`, [worldId]);
    // NPC equipment does not wear out.
    await db.query(`UPDATE inventory_stacks s SET condition_percent=100 FROM characters c, player_accounts a
      WHERE c.id=s.character_id AND a.id=c.account_id AND a.is_npc AND c.world_id=$1`, [worldId]);

    // Street prices drift between 60% and 160% of base. Demand refills hourly.
    await db.query(`INSERT INTO market_prices SELECT d.id, i.id, i.base_value_minor, $2, now()+interval '1 hour'
      FROM districts d JOIN items i ON i.world_id=d.world_id WHERE d.world_id=$1 AND i.metadata ? 'illegal' AND i.metadata ? 'substance'
      ON CONFLICT DO NOTHING`, [worldId, w.config.demandPerHour]);
    const market = await all(db, `SELECT m.*, i.base_value_minor AS base FROM market_prices m JOIN items i ON i.id=m.item_id
      WHERE i.world_id=$1 ORDER BY m.district_id, i.item_key`, [worldId]);
    for (const m of market) {
      const price = Math.round(Math.min(m.base * 1.6, Math.max(m.base * 0.6, m.price + m.base * (w.rng() * 0.3 - 0.15))));
      await db.query(`UPDATE market_prices SET price=$3, demand_left=CASE WHEN demand_reset_at<=now() THEN $4 ELSE demand_left END,
        demand_reset_at=CASE WHEN demand_reset_at<=now() THEN now()+interval '1 hour' ELSE demand_reset_at END
        WHERE district_id=$1 AND item_id=$2`, [m.district_id, m.item_id, price, w.config.demandPerHour]);
    }

    // Wanted heat fades in whole minutes; open cases stay open.
    await db.query(
      `UPDATE wanted_status s SET heat_score=GREATEST(0, s.heat_score - m.n*$2::int),
         wanted_stars=wanted_stars_for_heat(GREATEST(0, s.heat_score - m.n*$2::int)),
         last_decay_at=s.last_decay_at + make_interval(mins => m.n), updated_at=now()
       FROM (SELECT character_id, floor(extract(epoch FROM now()-last_decay_at)/60)::int AS n FROM wanted_status) m, characters c
       WHERE m.character_id=s.character_id AND c.id=s.character_id AND c.world_id=$1 AND m.n>0`,
      [worldId, w.config.heatDecayPerMinute]);

    await db.query(`UPDATE characters SET health=LEAST(max_health, health+5) WHERE world_id=$1 AND health<max_health`, [worldId]);
    await db.query(`UPDATE business_inventory SET quantity=LEAST(20, quantity+2) WHERE quantity<20 AND unit_price_minor>0
      AND business_id IN (SELECT id FROM businesses WHERE world_id=$1)`, [worldId]);

    // NPC criminals roam and break the law, which gives police players cases to work.
    const crooks = NPCS.filter((n) => n.role === 'criminal').map((n) => n.name);
    const npcs: Character[] = await all(db, `SELECT c.* FROM characters c JOIN player_accounts a ON a.id=c.account_id
      WHERE c.world_id=$1 AND a.is_npc AND c.status='active' AND c.name=ANY($2)`, [worldId, crooks]);
    for (const npc of npcs) {
      if (w.rng() >= w.config.npcCrimeChance) continue;
      const open = await one(db, `SELECT count(*) AS n FROM police_case_suspects s JOIN police_cases k ON k.id=s.case_id
        WHERE s.character_id=$1 AND k.status IN ('open','active')`, [npc.id]);
      if (open.n >= 2) continue;
      const districts = await all(db, 'SELECT id, name FROM districts WHERE city_id=$1 ORDER BY slug', [npc.city_id]);
      const to = districts[between(w.rng, 0, districts.length - 1)];
      await db.query('UPDATE characters SET district_id=$2 WHERE id=$1', [npc.id, to.id]);
      await recordCrime(w, { ...npc, district_id: to.id }, 'theft', 'success', 12, true);
      await emit(w, npc, 'npc.crime', `📰 ${npc.name} was seen causing trouble at ${to.name}`, 'public');
    }

    // NPC police sometimes catch heavily wanted players.
    const targets: Character[] = await all(db, `SELECT c.* FROM characters c JOIN player_accounts a ON a.id=c.account_id
      JOIN wanted_status s ON s.character_id=c.id WHERE c.world_id=$1 AND NOT a.is_npc AND c.status='active' AND s.wanted_stars>=3`, [worldId]);
    for (const t of targets) if (w.rng() < w.config.npcArrestChance) await jail(w, t, null, null, 'npc_patrol');
  });
}
