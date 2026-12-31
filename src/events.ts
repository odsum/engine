// Outbox delivery. An event is marked delivered only if `send` succeeds (at least once).
import type pg from 'pg';
import { transaction, type Db } from './db.ts';
import { publicEventText } from './relay-policy.ts';

export type Delivery = { id: number; type: string; text: string; room: boolean; to: string[] }; // to = chat user IDs

// Who should hear an event. null means nobody in chat.
async function route(db: Db, provider: string, e: any): Promise<Delivery | null> {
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
  return !echo && (room || to.length) ? { id: e.id, type: e.event_type, text: room ? publicEventText(e.event_type,e.payload.text) : e.payload.text, room, to } : null;
}

export async function deliverEvents(pool: pg.Pool, worldId: string, provider: string, send: (d: Delivery) => Promise<void> | void) {
  return transaction(pool, async (db) => {
    const { rows } = await db.query(
      `SELECT * FROM game_events WHERE world_id=$1 AND delivered_at IS NULL ORDER BY id LIMIT 50 FOR UPDATE SKIP LOCKED`, [worldId]);
    for (const e of rows) {
      const d = await route(db, provider, e);
      if (d) await send(d);
      await db.query('UPDATE game_events SET delivered_at=now() WHERE id=$1', [e.id]);
    }
    return rows.length;
  });
}

// Sidebar headlines have an independent cursor. Never replay old private deliveries here.
export async function cityNews(pool:pg.Pool,worldId:string,cityId:string,after:number){
  const {rows}=await pool.query(`SELECT id,event_type AS type,payload->>'text' AS text,created_at AS at
    FROM game_events WHERE world_id=$1 AND city_id=$2 AND visibility='public'
    AND id>$3 AND created_at>=now()-interval '48 hours' AND NULLIF(trim(payload->>'text'),'') IS NOT NULL
    ORDER BY id DESC LIMIT 60`,[worldId,cityId,after]);
  const cursor=rows[0]?.id??after;
  return {cursor,events:rows.reverse().map(e=>({...e,text:publicEventText(e.type,e.text)}))};
}

// One polling player's news: what is public in their city, plus what is addressed to them. Nothing is marked;
// the client remembers the cursor. Writers hold the world lock, so IDs become visible in order.
export async function feed(pool: pg.Pool, worldId: string, cityId: string, provider: string, userId: string, after: number) {
  return transaction(pool, async (db) => {
    const { rows } = await db.query(
      `SELECT * FROM game_events WHERE world_id=$1 AND id>$2 AND (city_id=$3 OR visibility <> 'public') ORDER BY id LIMIT 50`,
      [worldId, after, cityId]);
    const events: { id: number; type: string; text: string; at?:string; private?:boolean }[] = [];
    for (const e of rows) {
      const d = await route(db, provider, e);
      if (d && (d.room || d.to.includes(userId))) events.push({ id: d.id, type: d.type, text: d.text, at: e.created_at?.toISOString?.(), ...(!d.room?{private:true}:{}) });
    }
    return { events, cursor: rows.at(-1)?.id ?? after };
  });
}

// Trusted room relays receive public news once, and private events with explicit recipients.
export async function botFeed(pool: pg.Pool, worldId: string, cityId: string, provider: string, after: number, online: string[], options:{publicOnly?:boolean;news?:boolean;homeAlerts?:boolean}={}) {
  return transaction(pool, async (db) => {
    const { rows } = await db.query(
      'SELECT * FROM game_events WHERE world_id=$1 AND id>$2 AND city_id=$3 ORDER BY id LIMIT 50',
      [worldId, after, cityId]);
    const events: Delivery[] = [];
    const allowed = new Set(online);
    for (const e of rows) {
      const addressedHomeAlert=options.homeAlerts===true&&['home.raid.alert','trade.received'].includes(e.event_type)&&e.visibility==='character_private';
      if(!addressedHomeAlert&&e.event_type!=='market.listed'&&(options.news===false || options.publicOnly&&e.visibility!=='public'))continue;
      const d = await route(db, provider, e);
      if (!d || typeof d.text !== 'string') continue;
      d.to = d.to.filter(u => allowed.has(u));
      if (d.room || d.to.length) events.push(d);
    }
    return { events, cursor: Number(rows.at(-1)?.id ?? after) };
  });
}
