import {hasVehicle} from './handlers/vehicles.ts';
import { createHash } from 'node:crypto';
import type pg from 'pg';
import { transaction, type Db } from './db.ts';
import { parse, commandSuggestions, type Input, type Parsed } from './commands.ts';
import { DEFAULTS, type Config } from './config.ts';
import { jailStatus,releaseDue } from './sentencing.ts';
import { hospitalStatus,dischargeDue } from './hospital.ts';
import { settleEffects } from './gear.ts';
import { GameError } from './errors.ts';
import type { Rng } from './core.ts';

// accountId comes from the adapter's authentication, never from the player's payload.
export type Request = { accountId: string; worldId: string; requestId?: string; input: Input };
export type Options = { rng?: Rng; excludedAccounts?: string[]; onlineAccounts?: string[] };
export type Result =
  | { success: true; action: string; data: any }
  | { success: false; action: string | null; error: { code: string; details: Record<string, unknown> } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Mutations and the world tick run one at a time per world. Simple, and no deadlocks between players.
export const lockWorld = (db: Db, worldId: string) => db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [worldId]);

// Counted outside the command transaction, so failed commands count too.
async function rateLimit(pool: pg.Pool, accountId: string, worldId: string) {
  const world = (await pool.query('SELECT config FROM worlds WHERE id=$1', [worldId])).rows[0];
  const c: Config = { ...DEFAULTS, ...world?.config };
  const r = await pool.query(
    `INSERT INTO rate_limits AS r (account_id, window_start, hits)
     SELECT id, now(), 1 FROM player_accounts WHERE id=$1
     ON CONFLICT (account_id) DO UPDATE SET
       window_start = CASE WHEN r.window_start < now() - make_interval(secs => $2) THEN now() ELSE r.window_start END,
       hits = CASE WHEN r.window_start < now() - make_interval(secs => $2) THEN 1 ELSE r.hits + 1 END
     RETURNING hits`, [accountId, c.rateLimitWindowSeconds]);
  if (r.rows[0]?.hits > c.rateLimitMax) throw new GameError('RATE_LIMITED');
}

async function run(db: Db, req: Request, { command, params }: Parsed, rng: Rng, excludedAccounts?: string[], onlineAccounts?:string[]): Promise<Result> {
  const account = (await db.query('SELECT status, is_npc FROM player_accounts WHERE id=$1', [req.accountId])).rows[0];
  if (!account || account.is_npc) throw new GameError('UNAUTHORIZED');
  if (account.status !== 'active') throw new GameError('FORBIDDEN');

  const mutation = command.type === 'mutation';
  if (mutation) {
    if (!UUID.test(req.requestId ?? '')) throw new GameError('INVALID_ARGUMENT', { parameter: 'requestId' });
    await lockWorld(db, req.worldId);
    const hash = createHash('sha256').update(JSON.stringify([req.worldId, command.name, params])).digest('hex');
    const claim = await db.query(
      `INSERT INTO idempotency_records(account_id, request_id, action, request_hash) VALUES ($1,$2,$3,$4)
       ON CONFLICT (account_id, request_id) DO NOTHING`, [req.accountId, req.requestId, command.name, hash]);
    if (!claim.rowCount) {
      const prior = (await db.query('SELECT request_hash, response FROM idempotency_records WHERE account_id=$1 AND request_id=$2',
        [req.accountId, req.requestId])).rows[0];
      if (prior.request_hash !== hash) throw new GameError('REQUEST_ID_REUSED');
      return prior.response;
    }
  }

  // A fight must not use stale energy for either attacker or defender.
  if(mutation){
    const current=(await db.query('SELECT config FROM worlds WHERE id=$1',[req.worldId])).rows[0];
    if(current)await settleEffects({db,config:{...DEFAULTS,...current.config},rng,requestId:req.requestId??''},req.worldId);
  }
  const character = (await db.query(
    `SELECT c.*, COALESCE(c.session_nick,c.name) AS name, w.config AS world_config FROM characters c JOIN worlds w ON w.id=c.world_id
     WHERE c.account_id=$1 AND c.world_id=$2 AND c.status <> 'deleted' AND w.status='active'`,
    [req.accountId, req.worldId])).rows[0];
  if (!character) throw new GameError('CHARACTER_NOT_FOUND');
  const config: Config = { ...DEFAULTS, ...character.world_config };
  // Queries as well as mutations can observe release without waiting for the heartbeat.
  if (character.status === 'jailed') {
    if(!mutation)await lockWorld(db,req.worldId);
    const freed=await releaseDue({db,config,rng,requestId:req.requestId??''},req.worldId,character.id);
    if(freed.length || (await db.query('SELECT status FROM characters WHERE id=$1',[character.id])).rows[0]?.status==='active'){
      character.status='active';
      if(command.name==='police.bail'){
        const result:Result={success:true,action:command.name,data:{cost:0,expired:true}};
        await db.query(`UPDATE idempotency_records SET status='completed',response=$3,completed_at=now() WHERE account_id=$1 AND request_id=$2`,[req.accountId,req.requestId,result]);
        return result;
      }
    }
  }
  if(character.status==='hospitalized'){
    if(!mutation)await lockWorld(db,req.worldId);
    const discharged=await dischargeDue({db,config,rng,requestId:req.requestId??''},req.worldId,character.id);
    const fresh=discharged[0]??(await db.query('SELECT status,health FROM characters WHERE id=$1',[character.id])).rows[0];
    if(fresh?.status==='active'){character.status='active';character.health=fresh.health;}
  }
  if (!command.allowedStates.includes(character.status)) {
    const j=character.status==='jailed'?await jailStatus({db,config,rng,requestId:req.requestId??''},character.id):null;
    if(character.status==='hospitalized'){
      const h=await hospitalStatus({db,config,rng,requestId:req.requestId??''},character.id);
      throw new GameError('IN_HOSPITAL',{remainingSeconds:h?.remainingSeconds??0});
    }
    throw new GameError(character.status === 'jailed' ? 'IN_JAIL' : 'FORBIDDEN',j?{remainingSeconds:j.remainingSeconds,bailCost:j.bailCost,courtPhase:j.courtPhase,hearingSeconds:j.hearingSeconds}:{});
  }

  if (command.cooldownKey && !(command.name==='city.travel'&&await hasVehicle({db},character.id))) {
    const cd = (await db.query(
      `SELECT ceil(extract(epoch FROM available_at - clock_timestamp()))::int AS wait FROM cooldowns
       WHERE character_id=$1 AND action_key=$2 AND available_at > clock_timestamp()`, [character.id, command.name])).rows[0];
    if (cd) throw new GameError('COOLDOWN_ACTIVE', { retryAfterSeconds: cd.wait });
  }

  // Resolve shortcuts against the current city/world, never the shipped starter fixture.
  const resolved={...params};
  for(const key of ['district','item']){
    if(typeof resolved[key]!=='string'||!/^\d+$/.test(resolved[key]))continue;
    const row=(await db.query(key==='district'?'SELECT slug AS key FROM districts WHERE city_id=$1 AND shortcut=$2':'SELECT item_key AS key FROM items WHERE world_id=$1 AND shortcut=$2',
      [key==='district'?character.city_id:character.world_id,Number(resolved[key])])).rows[0];
    if(!row)throw new GameError(key==='district'?'UNKNOWN_PLACE':'ITEM_NOT_FOUND');
    resolved[key]=row.key;
  }
  const data = await command.handler({ db, config, rng, requestId: req.requestId ?? '', character, excludedAccounts, onlineAccounts }, resolved);
  // Never extend recent activity for a background profile/look refresh, failed
  // command, or replay. Only actual game mutations make a player an NPC target.
  if (mutation) await db.query('UPDATE characters SET last_played_at=now() WHERE id=$1',[character.id]);
  const result: Result = { success: true, action: command.name, data };

  if (command.cooldownKey && !(command.name==='city.travel'&&await hasVehicle({db},character.id))) {
    await db.query(
      `INSERT INTO cooldowns(character_id, action_key, available_at)
       VALUES ($1,$2,clock_timestamp() + make_interval(secs => $3))
       ON CONFLICT (character_id, action_key) DO UPDATE SET available_at=EXCLUDED.available_at, updated_at=now()`,
      [character.id, command.name, config[command.cooldownKey]]);
  }
  if (mutation) {
    await db.query(`UPDATE idempotency_records SET status='completed', response=$3, completed_at=now()
      WHERE account_id=$1 AND request_id=$2`, [req.accountId, req.requestId, result]);
  }
  return result;
}

export async function execute(pool: pg.Pool, req: Request, options: Options = {}): Promise<Result> {
  let action: string | null = null;
  try {
    if (!UUID.test(req.accountId) || !UUID.test(req.worldId)) throw new GameError('UNAUTHORIZED');
    await rateLimit(pool, req.accountId, req.worldId);
    const parsed = parse(req.input);
    action = parsed.command.name;
    // Success is returned only after COMMIT.
    return await transaction(pool, (db) => run(db, req, parsed, options.rng ?? Math.random, options.excludedAccounts, options.onlineAccounts));
  } catch (e: any) {
    if (e instanceof GameError) {
      if (e.code === 'FORBIDDEN') {
        // Refused attempts are audited after the rollback.
        await pool.query(`INSERT INTO audit_logs(account_id, world_id, action, reason) VALUES ($1,$2,$3,'forbidden')`,
          [req.accountId, req.worldId, action]).catch(() => {});
      }
      const details=action===null&&['INVALID_COMMAND','INVALID_ARGUMENT'].includes(e.code)?{...e.details,usage:commandSuggestions(req.input)}:e.details;
      return { success: false, action, error: { code: e.code, details } };
    }
    if (e?.code === 'P0001' && String(e.message).startsWith('Insufficient funds')) {
      return { success: false, action, error: { code: 'INSUFFICIENT_FUNDS', details: {} } };
    }
    console.error(e); // server log only
    return { success: false, action, error: { code: 'INTERNAL_ERROR', details: {} } };
  }
}
