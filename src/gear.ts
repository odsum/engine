// Shared rules for equipment, substances and contraband.
import { GameError } from './errors.ts';
import { one, all, emit, type World, type Character } from './core.ts';

export const UPGRADES: Record<string, { slot?: string; cost: number }> = {
  grip: { slot: 'weapon', cost: 100 },     // +1 attack
  reinforced: { cost: 120 },               // wears half as fast
  lining: { slot: 'armour', cost: 100 },   // +1 defence
};

export const findItem = async (w: World, worldId: string, name: string) => {
  const i = await one(w.db, `SELECT * FROM items WHERE world_id=$1 AND (item_key=lower($2) OR lower(name)=lower($2))`, [worldId, name]);
  if (!i) throw new GameError('ITEM_NOT_FOUND');
  return i;
};

export const licensed = async (w: World, characterId: string) =>
  !!(await one(w.db, `SELECT 1 FROM licences WHERE character_id=$1 AND status='active'`, [characterId]));

// Expired boosts hit back once. Safe to call at any time.
export async function settleEffects(w: World, worldId: string) {
  const due = await all(w.db,
    `UPDATE active_effects e SET drawback_applied=true FROM characters c
     WHERE c.id=e.character_id AND c.world_id=$1 AND e.ends_at<=clock_timestamp() AND NOT e.drawback_applied
     RETURNING c.*, e.item_key`, [worldId]);
  for (const c of due) {
    if (c.item_key !== 'neon') continue;
    await w.db.query('UPDATE characters SET health=GREATEST(1, health-15) WHERE id=$1', [c.id]);
    await emit(w, c, 'substance.crash', '🫠 The Neon wore off: -15 ❤️');
  }
}

export const effect = (w: World, characterId: string) => one(w.db,
  `SELECT item_key, ends_at>clock_timestamp() AS boosting, blocked_until>clock_timestamp() AS blocked
   FROM active_effects WHERE character_id=$1`, [characterId]);

export type Gear = { attack: number; defence: number; firearm: boolean; items: string[] };

export async function gear(w: World, characterId: string): Promise<Gear> {
  const rows = await all(w.db,
    `SELECT i.name, i.metadata AS m, s.metadata->>'upgrade' AS upgrade FROM equipment_slots q
     JOIN inventory_stacks s ON s.character_id=q.character_id AND s.item_id=q.item_id
     JOIN items i ON i.id=q.item_id WHERE q.character_id=$1 AND s.condition_percent>0`, [characterId]);
  const g: Gear = { attack: 0, defence: 0, firearm: false, items: [] };
  for (const r of rows) {
    g.attack += (r.m.attack ?? 0) + (r.upgrade === 'grip' ? 1 : 0);
    g.defence += (r.m.defence ?? 0) + (r.upgrade === 'lining' ? 1 : 0);
    g.firearm ||= !!r.m.firearm;
    g.items.push(r.name);
  }
  const e = await effect(w, characterId);
  if (e?.item_key === 'neon' && e.boosting) g.attack += 3;
  if (e?.item_key === 'greenleaf' && !e.boosting && e.blocked) g.attack -= 2;
  return g;
}

export async function wear(w: World, characterId: string) {
  await w.db.query(
    `UPDATE inventory_stacks s SET condition_percent=GREATEST(0, condition_percent -
       CASE WHEN s.metadata->>'upgrade'='reinforced' THEN 3 ELSE 5 END)
     FROM equipment_slots q WHERE q.character_id=s.character_id AND q.item_id=s.item_id AND s.character_id=$1`, [characterId]);
}

// Removes contraband from the person, never from a stash. `all` also takes licensed firearms (on arrest).
export async function confiscate(w: World, characterId: string, arrest: boolean): Promise<string[]> {
  const keep = !arrest && (await licensed(w, characterId));
  const found = await all(w.db,
    `SELECT i.id, i.name, s.quantity FROM inventory_stacks s JOIN items i ON i.id=s.item_id
     WHERE s.character_id=$1 AND (i.metadata ? 'illegal' OR (i.metadata ? 'licence' AND NOT $2))`, [characterId, keep]);
  for (const f of found) {
    await w.db.query('DELETE FROM equipment_slots WHERE character_id=$1 AND item_id=$2', [characterId, f.id]);
    await w.db.query('DELETE FROM inventory_stacks WHERE character_id=$1 AND item_id=$2', [characterId, f.id]);
  }
  return found.map((f) => `${f.quantity}× ${f.name}`);
}

export const carriedSubstances = async (w: World, characterId: string): Promise<number> =>
  (await one(w.db, `SELECT COALESCE(SUM(s.quantity),0)::int AS n FROM inventory_stacks s JOIN items i ON i.id=s.item_id
    WHERE s.character_id=$1 AND i.metadata ? 'substance'`, [characterId])).n;

export const holdsContraband = async (w: World, characterId: string) => !!(await one(w.db,
  `SELECT 1 WHERE EXISTS(SELECT 1 FROM (SELECT character_id, item_id FROM inventory_stacks UNION ALL SELECT character_id, item_id FROM stashes) s
   JOIN items i ON i.id=s.item_id WHERE s.character_id=$1 AND i.metadata ? 'illegal')
   OR EXISTS(SELECT 1 FROM grow_plots WHERE character_id=$1)`, [characterId]));
