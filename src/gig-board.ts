// The contact's actual district, not the destination business, determines where
// offers can be accepted. All reads and refreshes use the same definition.
import type { Db } from './db.ts';
export const GIG_CONTACTS = `
  SELECT t.id AS template_id,t.world_id,b.city_id,b.id AS business_id,
    npc.id AS boss_id,npc.district_id,d.name AS district,d.slug AS district_slug,t.recommended_level,npc.name AS boss_name
  FROM hustle_templates t
  JOIN businesses b ON b.id=(t.config->>'to')::uuid AND b.world_id=t.world_id
  JOIN characters npc ON npc.world_id=t.world_id AND npc.city_id=b.city_id AND (npc.id=t.boss_character_id OR (t.boss_character_id IS NULL AND npc.name=t.config->>'boss')) AND npc.status='active'
  JOIN player_accounts a ON a.id=npc.account_id AND a.is_npc AND a.status='active'
  JOIN districts d ON d.id=npc.district_id AND d.city_id=b.city_id
  WHERE t.active
`;
export const DISTRICT_GIG_LIMIT=3;

// World tick owns the advisory lock. Trim only unclaimed offers (including
// legacy duplicate stock); preserve accepted missions and their deadlines.
// Oldest-recently-offered templates rotate into newly freed slots.
export async function refreshGigBoard(db:Db,worldId:string,limit=DISTRICT_GIG_LIMIT,offerSeconds=3600){
  await db.query(`WITH contacts AS (${GIG_CONTACTS}),
    copies AS (
      SELECT m.id,m.code,c.district_id,c.recommended_level,
        row_number() OVER(PARTITION BY m.template_id ORDER BY m.code) AS copy
      FROM hustle_missions m JOIN contacts c ON c.template_id=m.template_id AND c.city_id=m.city_id
      WHERE m.world_id=$1 AND m.status='available' AND m.expires_at>clock_timestamp()
    ), slots AS (
      SELECT id,row_number() OVER(PARTITION BY district_id ORDER BY recommended_level,code) AS slot
      FROM copies WHERE copy=1
    )
    UPDATE hustle_missions SET status='expired' WHERE world_id=$1 AND status='available'
      AND id NOT IN (SELECT id FROM slots WHERE slot <= $2::int)`, [worldId,limit]);
  await db.query(`WITH contacts AS (${GIG_CONTACTS}),
    available AS (
      SELECT c.district_id,count(*)::int AS n FROM contacts c JOIN hustle_missions m
        ON m.template_id=c.template_id AND m.city_id=c.city_id
      WHERE m.world_id=$1 AND m.status='available' GROUP BY c.district_id
    ), last_offer AS (
      SELECT template_id,max(created_at) AS last_at FROM hustle_missions WHERE world_id=$1 GROUP BY template_id
    ), candidates AS (
      SELECT c.*,row_number() OVER(PARTITION BY c.district_id
        ORDER BY h.last_at NULLS FIRST,c.recommended_level,t.template_key) AS slot
      FROM contacts c JOIN hustle_templates t ON t.id=c.template_id
      LEFT JOIN last_offer h ON h.template_id=c.template_id
      WHERE c.world_id=$1 AND NOT EXISTS (
        SELECT 1 FROM hustle_missions m WHERE m.template_id=c.template_id AND m.status='available')
    )
    INSERT INTO hustle_missions(template_id,world_id,city_id,target_business_id,item_id,required_quantity,
      reward_minor,xp_reward,reputation_reward,expires_at)
    SELECT t.id,t.world_id,c.city_id,c.business_id,t.item_id,t.min_quantity,t.base_reward_minor,
      t.xp_reward,t.reputation_reward,now()+make_interval(secs=>$3::int)
    FROM candidates c JOIN hustle_templates t ON t.id=c.template_id
    LEFT JOIN available a ON a.district_id=c.district_id
    WHERE c.slot <= GREATEST(0,$2::int-COALESCE(a.n,0))`,[worldId,limit,offerSeconds]);
}
