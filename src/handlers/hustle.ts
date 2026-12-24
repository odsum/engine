import { GameError } from '../errors.ts';
import { one, all, emit, addHeat, removeItem, transfer, system, wallet, grantXp, type Ctx, type Params } from '../core.ts';
import { effect } from '../gear.ts';

export async function list(ctx: Ctx) {
  const c = ctx.character;
  const missions = await all(ctx.db,
    `SELECT code, title, boss, item, quantity, "dropAt", "dropPlace", reward, xp, status FROM (
       SELECT m.code, t.title_template AS title, t.config->>'boss' AS boss, i.name AS item, m.required_quantity AS quantity,
              d.name AS "dropAt", b.name AS "dropPlace", m.reward_minor AS reward, m.xp_reward AS xp, m.status,
              t.recommended_level AS lvl,
              row_number() OVER (PARTITION BY m.template_id, m.status ORDER BY m.code) AS n
       FROM hustle_missions m JOIN hustle_templates t ON t.id=m.template_id
       LEFT JOIN items i ON i.id=m.item_id LEFT JOIN businesses b ON b.id=m.target_business_id
       LEFT JOIN districts d ON d.id=b.district_id
       WHERE m.world_id=$1 AND m.city_id=$2 AND (
         (m.status='available' AND m.expires_at > clock_timestamp() AND t.recommended_level <= $3)
         OR (m.assigned_character_id=$4 AND m.status IN ('accepted','in_progress') AND m.deadline_at > clock_timestamp()))
     ) x WHERE n=1 ORDER BY (status='available'), lvl, code`, [c.world_id, c.city_id, c.level, c.id]);
  return { missions };
}

async function lock(ctx: Ctx, code: number) {
  const m = await one(ctx.db,
    `SELECT m.*, t.recommended_level, t.time_limit_seconds, t.config AS template, b.district_id AS target_district,
            m.expires_at <= clock_timestamp() AS offer_expired, m.deadline_at <= clock_timestamp() AS past_deadline
     FROM hustle_missions m JOIN hustle_templates t ON t.id=m.template_id
     LEFT JOIN businesses b ON b.id=m.target_business_id
     WHERE m.code=$1 AND m.world_id=$2 AND m.city_id=$3 FOR UPDATE OF m`,
    [code, ctx.character.world_id, ctx.character.city_id]);
  if (!m) throw new GameError('MISSION_NOT_FOUND');
  return m;
}

export async function accept(ctx: Ctx, p: Params) {
  const c = ctx.character, m = await lock(ctx, p.mission_id);
  const e = await effect(ctx, c.id);
  if (e?.item_key === 'halo' && !e.boosting && e.blocked) throw new GameError('TOO_GROGGY');
  if (m.status === 'expired' || (m.status === 'available' && m.offer_expired)) throw new GameError('MISSION_EXPIRED');
  if (m.status !== 'available') throw new GameError('MISSION_UNAVAILABLE');
  if (c.level < m.recommended_level) throw new GameError('LEVEL_TOO_LOW', { required: m.recommended_level });
  const active = await one(ctx.db, `SELECT count(*) AS n FROM hustle_missions WHERE assigned_character_id=$1
    AND status IN ('accepted','in_progress') AND deadline_at > clock_timestamp()`, [c.id]);
  if (active.n >= ctx.config.maxActiveMissions) throw new GameError('MISSION_LIMIT_REACHED');
  const r = await one(ctx.db,
    `UPDATE hustle_missions SET status='accepted', assigned_character_id=$2, accepted_at=clock_timestamp(),
       deadline_at=clock_timestamp() + make_interval(secs => $3) WHERE id=$1 RETURNING deadline_at`,
    [m.id, c.id, m.time_limit_seconds]);
  await emit(ctx, c, 'hustle.mission.accepted', `✅ Hustle #${m.code} accepted`);
  return { code: m.code, minutes: Math.round(m.time_limit_seconds / 60), deadline: r.deadline_at.toISOString() };
}

export async function complete(ctx: Ctx, p: Params) {
  const c = ctx.character, m = await lock(ctx, p.mission_id);
  if (m.assigned_character_id !== c.id) throw new GameError('MISSION_NOT_FOUND');
  if (m.status === 'completed') throw new GameError('ALREADY_COMPLETED');
  if (m.status === 'expired' || m.status === 'failed' || m.past_deadline) throw new GameError('MISSION_EXPIRED');
  if (!['accepted', 'in_progress'].includes(m.status)) throw new GameError('MISSION_UNAVAILABLE');
  if (m.target_district && m.target_district !== c.district_id) throw new GameError('WRONG_DESTINATION');
  if (m.item_id) {
    await removeItem(ctx, c.id, m.item_id, m.required_quantity);
    if (m.target_business_id) {
      await ctx.db.query(
        `INSERT INTO business_inventory(business_id, item_id, quantity) VALUES ($1,$2,$3)
         ON CONFLICT (business_id, item_id) DO UPDATE SET quantity=business_inventory.quantity+EXCLUDED.quantity`,
        [m.target_business_id, m.item_id, m.required_quantity]);
      await ctx.db.query(
        `INSERT INTO hustle_deliveries(mission_id, character_id, target_business_id, item_id, quantity, request_id)
         VALUES ($1,$2,$3,$4,$5,gen_random_uuid())`, [m.id, c.id, m.target_business_id, m.item_id, m.required_quantity]);
    }
  }
  await ctx.db.query(`UPDATE hustle_missions SET status='completed', completed_at=clock_timestamp() WHERE id=$1`, [m.id]);
  await transfer(ctx, c.world_id, 'mission.reward', system('mission_rewards'), wallet(c.id), m.reward_minor);
  const e = await effect(ctx, c.id);
  const gained = e?.item_key === 'halo' && e.boosting ? Math.floor(m.xp_reward * 1.25) : m.xp_reward;
  const xp = await grantXp(ctx, c.id, gained, m.reputation_reward);
  if (m.template.heat) await addHeat(ctx, c, m.template.heat);
  await emit(ctx, c, 'hustle.mission.completed', `🎉 ${c.name} finished a hustle`, 'public', { code: m.code });
  return { code: m.code, reward: m.reward_minor, xp: gained, ...xp };
}
