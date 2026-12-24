// Outbox delivery. An event is marked delivered only if `send` succeeds (at least once).
import type pg from 'pg';
import { transaction } from './db.ts';

export type Delivery = { id: number; type: string; text: string; room: boolean; to: string[] }; // to = chat user IDs

export async function deliverEvents(pool: pg.Pool, worldId: string, provider: string, send: (d: Delivery) => Promise<void> | void) {
  return transaction(pool, async (db) => {
    const { rows } = await db.query(
      `SELECT * FROM game_events WHERE world_id=$1 AND delivered_at IS NULL ORDER BY id LIMIT 50 FOR UPDATE SKIP LOCKED`, [worldId]);
    for (const e of rows) {
      const room = e.visibility === 'public';
      let to: string[] = [];
      if (!room) {
        const audience =
          e.visibility === 'character_private' ? ['c.id=$2', e.actor_character_id]
          : e.visibility === 'police_private' ? [`EXISTS(SELECT 1 FROM police_officers o JOIN police_departments d ON d.id=o.department_id
              WHERE o.character_id=c.id AND o.status='active' AND d.city_id=$2)`, e.city_id]
          : e.visibility === 'organization_private' ? [`EXISTS(SELECT 1 FROM organization_members m
              WHERE m.character_id=c.id AND m.status='active' AND m.organization_id=$2)`, e.payload.organizationId]
          : null; // business_private and admin_private have no chat audience
        if (audience) {
          to = (await db.query(
            `SELECT p.provider_user_id AS u FROM characters c JOIN platform_identities p ON p.account_id=c.account_id
             WHERE p.provider=$1 AND ${audience[0]}`, [provider, audience[1]])).rows.map((r) => r.u);
        }
      }
      // The command reply already tells the actor about these.
      const echo = ['character.travelled', 'hustle.mission.accepted', 'job.completed'].includes(e.event_type);
      if (!echo && (room || to.length)) await send({ id: e.id, type: e.event_type, text: e.payload.text, room, to });
      await db.query('UPDATE game_events SET delivered_at=now() WHERE id=$1', [e.id]);
    }
    return rows.length;
  });
}
