import type { Db } from './db.ts';
import { requiredXp, type Config } from './config.ts';
import { GameError } from './errors.ts';

export type Character = {
  id: string; name: string; world_id: string; city_id: string; district_id: string; npc_role?:string;
  status: string; level: number; experience: number; reputation: number; health: number; max_health: number;
};
export type Rng = () => number; // [0,1). Server side only; injectable for tests.
export type World = { db: Db; config: Config; rng: Rng; requestId: string };
export type Ctx = World & { character: Character; excludedAccounts?: string[]; onlineAccounts?: string[] };
export type Params = Record<string, any>;

export const one = async (db: Db, sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows[0];
export const all = async (db: Db, sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows;
export const between = (rng: Rng, lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));

export type Visibility = 'public' | 'character_private' | 'police_private' | 'organization_private';
export async function emit(w: World, c: { world_id: string; city_id: string; id: string }, type: string,
  text: string, visibility: Visibility = 'character_private', extra: object = {}) {
  await w.db.query(
    `INSERT INTO game_events(world_id, city_id, actor_character_id, event_type, visibility, payload)
     VALUES ($1,$2,$3,$4,$5,$6)`, [c.world_id, c.city_id, c.id, type, visibility, { text, ...extra }]);
}

export async function audit(w: World, c: Character, action: string, targetId: string | null = null, after: object = {}) {
  await w.db.query(
    `INSERT INTO audit_logs(account_id, character_id, world_id, city_id, action, target_id, after_state, request_id)
     SELECT account_id, id, world_id, city_id, $2, $3, $4, $5 FROM characters WHERE id=$1`,
    [c.id, action, targetId, after, w.requestId]);
}

// ---- money: every movement goes through the ledger ----
export type Account = { kind: 'wallet' | 'bank' | 'business' | 'organization' | 'system' | 'vault'; key: string };
export const wallet = (characterId: string): Account => ({ kind: 'wallet', key: characterId });
export const bank = (characterId: string): Account => ({ kind: 'bank', key: characterId });
export const vault = (deedId:string):Account => ({kind:'vault',key:deedId});
export const system = (key: string): Account => ({ kind: 'system', key });

async function accountId(w: World, worldId: string, a: Account): Promise<string> {
  const code = `${a.kind}:${a.key}`;
  const owner = { wallet: 'character_id', bank: 'character_id', business: 'business_id', organization: 'organization_id', system: null, vault: null }[a.kind];
  // NPC businesses and system accounts are money sources and sinks, so they may go negative.
  const negative = a.kind === 'system' || a.kind === 'business';
  await w.db.query(
    `INSERT INTO ledger_accounts(world_id, account_code, account_kind, allow_negative${owner ? `, ${owner}` : ''})
     VALUES ($1,$2,$3,$4${owner ? ',$5' : ''}) ON CONFLICT (world_id, account_code) DO NOTHING`,
    [worldId, code, a.kind, negative, ...(owner ? [a.key] : [])]);
  return (await one(w.db, 'SELECT id FROM ledger_accounts WHERE world_id=$1 AND account_code=$2', [worldId, code])).id;
}

export async function balance(w: World, worldId: string, a: Account): Promise<number> {
  // Reading a missing account returns zero without creating a ledger account.
  return (await one(w.db, `SELECT COALESCE(SUM(e.amount_minor),0)::bigint AS b
    FROM ledger_accounts a JOIN transaction_entries e ON e.ledger_account_id=a.id
    WHERE a.world_id=$1 AND a.account_code=$2`, [worldId, a.kind+':'+a.key])).b;
}

export async function transfer(w: World, worldId: string, type: string, from: Account, to: Account, amount: number) {
  if (amount <= 0) return;
  const source = await accountId(w, worldId, from), target = await accountId(w, worldId, to);
  // One request may move money several times, so each transaction gets its own ID.
  // Duplicate requests are already stopped by idempotency_records.
  await w.db.query('SELECT post_ledger_transaction($1,gen_random_uuid(),$2,$3,$4)', [worldId, type, type,
    JSON.stringify([{ ledger_account_id: source, amount_minor: -amount }, { ledger_account_id: target, amount_minor: amount }])]);
}

// One initial virtual pocket allowance per NPC. Later robberies and fines use
// its real ledger balance; a replay or a second robber cannot replenish it.
export async function npcPocket(w:World,c:Character){
  const exists=await one(w.db,'SELECT 1 FROM ledger_accounts WHERE world_id=$1 AND account_code=$2',[c.world_id,'wallet:'+c.id]);
  if(!exists)await transfer(w,c.world_id,'npc.pocket',system('npc_cash'),wallet(c.id),80);
  return balance(w,c.world_id,wallet(c.id));
}

// ---- shared rules ----
export async function grantXp(w: World, characterId: string, xp: number, reputation = 0) {
  const c = await one(w.db, 'SELECT *,COALESCE(session_nick,name) AS name FROM characters WHERE id=$1', [characterId]);
  const experience = c.experience + xp;
  let level = c.level;
  while (experience >= requiredXp(level, w.config)) level++;
  await w.db.query('UPDATE characters SET experience=$2, level=$3, reputation=reputation+$4, updated_at=now() WHERE id=$1',
    [c.id, experience, level, reputation]);
  if (level > c.level) await emit(w, c, 'character.levelled_up', `⬆️ ${c.name} reached level ${level}`, 'public');
  return { level, levelledUp: level > c.level };
}

export async function addItem(w: World, characterId: string, itemId: string, quantity: number) {
  const r = await one(w.db,
    `INSERT INTO inventory_stacks(character_id, item_id, quantity) VALUES ($1,$2,$3)
     ON CONFLICT (character_id, item_id) DO UPDATE SET quantity=inventory_stacks.quantity+$3, updated_at=now()
     RETURNING quantity, (SELECT max_stack FROM items WHERE id=$2) AS max`, [characterId, itemId, quantity]);
  if (r.quantity > r.max) throw new GameError('INVENTORY_FULL');
}

export async function removeItem(w: World, characterId: string, itemId: string, quantity: number) {
  const s = await one(w.db, 'SELECT id, quantity FROM inventory_stacks WHERE character_id=$1 AND item_id=$2', [characterId, itemId]);
  const held: number = s?.quantity ?? 0;
  const listed=await one(w.db,"SELECT quantity FROM player_trade_offers WHERE seller_id=$1 AND item_id=$2 AND status='open'",[characterId,itemId]);
  if(listed&&held-quantity<listed.quantity)throw new GameError('ITEM_ON_SALE');
  if (held < quantity) throw new GameError('INSUFFICIENT_ITEMS', { required: quantity, held });
  if (held === quantity) {
    await w.db.query('DELETE FROM equipment_slots WHERE character_id=$1 AND item_id=$2', [characterId, itemId]);
    await w.db.query('DELETE FROM inventory_stacks WHERE id=$1', [s.id]);
  }
  else await w.db.query('UPDATE inventory_stacks SET quantity=quantity-$2, updated_at=now() WHERE id=$1', [s.id, quantity]);
}

export const stars = async (w: World, characterId: string): Promise<number> =>
  (await one(w.db, 'SELECT wanted_stars FROM wanted_status WHERE character_id=$1', [characterId]))?.wanted_stars ?? 0;

export async function addHeat(w: World, c: { id: string; name: string; world_id: string; city_id: string }, heat: number) {
  const before = await stars(w, c.id);
  const r = await one(w.db,
    `INSERT INTO wanted_status(character_id, heat_score, wanted_stars) VALUES ($1, LEAST($2::int,100), wanted_stars_for_heat(LEAST($2::int,100)))
     ON CONFLICT (character_id) DO UPDATE SET heat_score=LEAST(wanted_status.heat_score+$2::int,100),
       wanted_stars=wanted_stars_for_heat(LEAST(wanted_status.heat_score+$2::int,100)), updated_at=now(),
       -- Restart the decay clock when heat begins from zero.
       last_decay_at=CASE WHEN wanted_status.heat_score=0 THEN now() ELSE wanted_status.last_decay_at END
     RETURNING wanted_stars`, [c.id, heat]);
  if (r.wanted_stars > before) {
    await emit(w, c, 'police.wanted.changed', `🚨 ${c.name} is now ${'⭐'.repeat(r.wanted_stars)} wanted`, 'public');
  }
}

// Username is a stable platform identity. Nicknames and legacy character
// names are display aliases; ambiguous aliases never silently select a player.
export async function findPlayer(ctx:Ctx,name:string,local=false,allowNpc=false):Promise<Character & {is_npc:boolean;account_id:string}>{
  const target=String(name).trim(), username=target.replace(/^@/,'').toLowerCase();
  const rows=await all(ctx.db,`SELECT c.*,COALESCE(c.session_nick,c.name) AS name,a.is_npc,
    EXISTS(SELECT 1 FROM platform_identities p WHERE p.account_id=c.account_id AND lower(p.provider_user_id)=lower($3)) AS exact_user
    FROM characters c JOIN player_accounts a ON a.id=c.account_id
    WHERE c.world_id=$1 AND c.city_id=$2 AND c.status='active' AND a.status='active'
    AND ($4::uuid IS NULL OR c.district_id=$4) AND ($5 OR NOT a.is_npc)
    AND NOT (c.account_id=ANY($6::uuid[]))
    AND (lower(c.name)=lower($3) OR lower(c.session_nick)=lower($3) OR
      (a.is_npc AND lower(replace(c.name,'"',''))=lower($3)) OR
      EXISTS(SELECT 1 FROM platform_identities p WHERE p.account_id=c.account_id AND lower(p.provider_user_id)=lower($3)))
    ORDER BY exact_user DESC,c.id`,[ctx.character.world_id,ctx.character.city_id,username,local?ctx.character.district_id:null,allowNpc,ctx.excludedAccounts??[]]);
  const exact=rows.filter(r=>r.exact_user), matches=target.startsWith('@')?exact:exact.length?exact:rows;
  if(!matches.length)throw new GameError('TARGET_NOT_HERE');
  if(matches.length!==1)throw new GameError('AMBIGUOUS_TARGET');
  if(matches[0].id===ctx.character.id)throw new GameError('INVALID_ARGUMENT',{reason:'that is you'});
  return matches[0];
}
export const findHere = (ctx:Ctx,name:string) => findPlayer(ctx,name,true,true);

export const isOfficer = async (w: World, characterId: string) =>
  !!(await one(w.db, `SELECT 1 FROM police_officers WHERE character_id=$1 AND status='active'`, [characterId]));

export const isDealer = async (w: World, characterId: string) =>
  !!(await one(w.db, `SELECT 1 FROM employment_records e JOIN job_definitions j ON j.id=e.job_id
    WHERE e.character_id=$1 AND e.status='active' AND j.career_type='dealer'`, [characterId]));
