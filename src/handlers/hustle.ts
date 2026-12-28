import { remember } from '../relationships.ts';
import { GameError } from '../errors.ts';
import { one, all, emit, addHeat, removeItem, transfer, system, wallet, grantXp, isOfficer, type Ctx, type Params } from '../core.ts';
import { effect } from '../gear.ts';
import { buy } from './city.ts';
import { learn } from '../skills.ts';
import { GIG_CONTACTS } from '../gig-board.ts';

export async function list(ctx: Ctx) {
  const c = ctx.character;
  const here = await one(ctx.db,'SELECT name,slug FROM districts WHERE id=$1',[c.district_id]);
  const rows = await all(ctx.db,
    `WITH contacts AS (${GIG_CONTACTS})
     SELECT m.code, t.title_template AS title, COALESCE(n.name,t.config->>'boss') AS boss, i.name AS item, m.required_quantity AS quantity,
            d.name AS "dropAt", d.slug AS "dropSlug", b.name AS "dropPlace", m.reward_minor AS reward, m.xp_reward AS xp,
            m.status,t.config->>'skill' AS skill,g.district AS "bossDistrict",g.district_slug AS "bossSlug",
            COALESCE(g.district_id=$5,false) AS here
     FROM hustle_missions m JOIN hustle_templates t ON t.id=m.template_id
     LEFT JOIN contacts g ON g.template_id=t.id AND g.city_id=m.city_id
     LEFT JOIN characters n ON n.id=t.boss_character_id AND n.city_id=m.city_id AND n.world_id=m.world_id
     LEFT JOIN items i ON i.id=m.item_id LEFT JOIN businesses b ON b.id=m.target_business_id
     LEFT JOIN districts d ON d.id=b.district_id
     WHERE m.world_id=$1 AND m.city_id=$2 AND (
       (m.status='available' AND m.expires_at>clock_timestamp() AND t.recommended_level <= $3 AND g.district_id=$5)
       OR (m.assigned_character_id=$4 AND m.status IN ('accepted','in_progress') AND m.deadline_at>clock_timestamp()))
     ORDER BY (m.status='available'),t.recommended_level,m.code LIMIT $6::int`,
     [c.world_id,c.city_id,c.level,c.id,c.district_id,ctx.config.districtGigLimit+ctx.config.maxActiveMissions]);
  const missions=[...rows.filter(m=>m.status!=='available'),...rows.filter(m=>m.status==='available').slice(0,ctx.config.districtGigLimit)];
  const nearby=await all(ctx.db,`WITH contacts AS (${GIG_CONTACTS})
    SELECT g.district AS name,g.district_slug AS slug,LEAST(count(*),$4::int)::int AS count
    FROM contacts g JOIN hustle_missions m ON m.template_id=g.template_id AND m.city_id=g.city_id
    WHERE g.city_id=$1 AND g.district_id<>$2 AND g.recommended_level<=$3
      AND m.status='available' AND m.expires_at>clock_timestamp()
    GROUP BY g.district,g.district_slug ORDER BY g.district`,[c.city_id,c.district_id,c.level,ctx.config.districtGigLimit]);
  return {missions,district:here?.name,districtSlug:here?.slug,nearby};
}

async function lock(ctx: Ctx, code: number) {
  const m = await one(ctx.db,
    `WITH contacts AS (${GIG_CONTACTS})
     SELECT m.*, t.recommended_level, t.time_limit_seconds, t.config AS template, COALESCE(t.boss_character_id,g.boss_id) AS boss_id, b.district_id AS target_district,
            g.district_id AS boss_district,g.district AS boss_name,g.district_slug AS boss_slug,g.boss_name AS contact_name,
            m.expires_at <= clock_timestamp() AS offer_expired, m.deadline_at <= clock_timestamp() AS past_deadline
     FROM hustle_missions m JOIN hustle_templates t ON t.id=m.template_id
     LEFT JOIN businesses b ON b.id=m.target_business_id
     LEFT JOIN contacts g ON g.template_id=t.id AND g.city_id=m.city_id
     WHERE m.code=$1 AND m.world_id=$2 AND m.city_id=$3
     ORDER BY (m.status IN ('available','accepted','in_progress')) DESC,m.created_at DESC,m.id LIMIT 1 FOR UPDATE OF m`,
    [code, ctx.character.world_id, ctx.character.city_id]);
  if (!m) throw new GameError('MISSION_NOT_FOUND');
  return m;
}

function requireContact(c:Ctx['character'],m:any){
  if(!m.boss_district)throw new GameError('GIG_CONTACT_UNAVAILABLE');
  if(m.boss_district!==c.district_id)throw new GameError('GIG_WRONG_DISTRICT',{district:m.boss_name,slug:m.boss_slug,boss:m.contact_name??m.template.boss});
}

export async function accept(ctx: Ctx, p: Params) {
  const c = ctx.character, m = await lock(ctx, p.mission_id);
  const e = await effect(ctx, c.id);
  if (e?.item_key === 'halo' && !e.boosting && e.blocked) throw new GameError('TOO_GROGGY');
  if (m.status === 'expired' || (m.status === 'available' && m.offer_expired)) throw new GameError('MISSION_EXPIRED');
  if (m.status !== 'available') throw new GameError('MISSION_UNAVAILABLE');
  requireContact(c,m);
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
  if (m.template.heat && await isOfficer(ctx,c.id)) throw new GameError('OFFICERS_CANNOT');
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
  const skill=await learn(ctx,(m.template.skill&&await one(ctx.db,'SELECT 1 FROM skill_definitions WHERE world_id=$1 AND skill_key=$2',[ctx.character.world_id,m.template.skill]))?m.template.skill:m.template.heat?'street_trade':'logistics',ctx.config.careerSkillXp);
  if(m.boss_id)await remember(ctx,m.boss_id,c.id,'gig');
  return { code: m.code, reward: m.reward_minor, xp: gained, skill, ...xp };
}

// A short alternative to the manual accept / shop / travel / deliver loop.
// This does not move the character or bypass buy restrictions/costs. The entire
// assignment, supply purchase, delivery and reward are one world-locked transaction.
export async function quick(ctx: Ctx, p: Params) {
  const c=ctx.character, m=await lock(ctx,p.mission_id);
  if (m.status==='available') await accept(ctx,p);
  else if (m.assigned_character_id!==c.id) throw new GameError('MISSION_NOT_FOUND');
  if (!['available','accepted','in_progress'].includes(m.status)) throw new GameError(m.status==='completed'?'ALREADY_COMPLETED':'MISSION_UNAVAILABLE');
  if (m.past_deadline) throw new GameError('MISSION_EXPIRED');
  requireContact(c,m);
  if (m.template.heat && await isOfficer(ctx,c.id)) throw new GameError('OFFICERS_CANNOT');
  const e=await effect(ctx,c.id);
  if(e?.item_key==='halo'&&!e.boosting&&e.blocked)throw new GameError('TOO_GROGGY');
  let cost=0;
  if (m.item_id) {
    const held=await one(ctx.db,'SELECT quantity FROM inventory_stacks WHERE character_id=$1 AND item_id=$2',[c.id,m.item_id]);
    const missing=Math.max(0,m.required_quantity-(held?.quantity??0));
    if (missing) {
      const source=await one(ctx.db,`SELECT b.district_id,i.item_key FROM business_inventory bi
        JOIN businesses b ON b.id=bi.business_id JOIN items i ON i.id=bi.item_id
        WHERE b.city_id=$1 AND b.status='open' AND i.id=$2 AND bi.unit_price_minor>0 AND bi.quantity >= $3
        ORDER BY bi.unit_price_minor,b.id LIMIT 1`,[c.city_id,m.item_id,missing]);
      if (!source) throw new GameError('OUT_OF_STOCK');
      const purchase=await buy({...ctx,character:{...c,district_id:source.district_id}}, {item:source.item_key,quantity:missing});
      cost=purchase.cost;
      if(cost>m.reward_minor)throw new GameError('GIG_TOO_EXPENSIVE');
    }
  }
  const done=await complete({...ctx,character:{...c,district_id:m.target_district??c.district_id}},p);
  return {...done,cost,net:done.reward-cost};
}
