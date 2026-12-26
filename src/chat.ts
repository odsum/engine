import { renderCommandText } from './command-text.ts';
// The chat room adapter. A bot only has to call handleMessage() and deliverEvents().
import type pg from 'pg';
import { transaction } from './db.ts';
import { execute, lockWorld, type Options } from './engine.ts';
import { toText } from './format.ts';
import { presentation, type Visual } from './presentation.ts';
import { stableId } from './seed.ts';
import { transfer, system, wallet, type World } from './core.ts';
import { DEFAULTS } from './config.ts';
import { loadCatalog, EMPTY_CATALOG } from './catalog.ts';

export type Message = {
  provider: string;  // e.g. "discord"
  userId: string;    // the platform's own user ID (never the display name)
  messageId: string; // unique per message; a redelivered message keeps it
  text: string;
};
export type Reply = { text: string; private: boolean; action: string; ok: boolean; errorCode?: string; visual?: Visual } | null;

// Replies with personal data should go to the player, not the whole room.
const PRIVATE = new Set(['training.list','training.train','estate.list','estate.buy','estate.collect','estate.sell','estate.finance','estate.pay','estate.home','estate.select','estate.travel','estate.deposit','estate.withdraw','estate.security','estate.alarm','estate.patrol','hospital.status','hospital.treat','police.court','power.career','power.event','power.vote','profile.get', 'inventory.list', 'police.cases', 'police.investigate', 'crew.info', 'help.get', 'help.full', 'police.patrol', 'grow.start', 'gear.list', 'street.deal', 'stash.list', 'stash.put', 'stash.take', 'bank.balance', 'bank.deposit', 'bank.withdraw', 'skills.list', 'grow.list', 'grow.plant', 'grow.harvest', 'grow.abandon']);

async function join(pool: pg.Pool, worldId: string, m: Message, name: string, cityId: string | null): Promise<string> {
  if (!/^[A-Za-z][A-Za-z0-9 _-]{1,19}$/.test(name)) return '⚠️ Names are 2-20 letters or numbers, starting with a letter';
  return transaction(pool, async (db) => {
    await lockWorld(db, worldId);
    const found = (await db.query('SELECT account_id FROM platform_identities WHERE provider=$1 AND provider_user_id=$2', [m.provider, m.userId])).rows[0];
    const account = found?.account_id ?? stableId('account', m.provider, m.userId);
    if ((await db.query('SELECT 1 FROM characters WHERE account_id=$1 AND world_id=$2', [account, worldId])).rowCount) return renderCommandText('👤 You already have a character. Try [[me]]');
    if ((await db.query('SELECT 1 FROM characters WHERE world_id=$1 AND lower(name)=lower($2)', [worldId, name])).rowCount) return '🏷️ That name is taken';
    if (!found) {
      await db.query('INSERT INTO player_accounts(id, global_player_code) VALUES ($1,$2)', [account, `P${account.replaceAll('-', '').slice(0, 20)}`]);
      await db.query('INSERT INTO platform_identities(account_id, provider, provider_user_id, verified_at) VALUES ($1,$2,$3,now())', [account, m.provider, m.userId]);
    }
    const c = (await db.query(
      `INSERT INTO characters(account_id, world_id, city_id, district_id, name)
       SELECT $1, $2, d.city_id, d.id, $3 FROM districts d WHERE d.world_id=$2 AND d.slug='market' AND ($4::uuid IS NULL OR d.city_id=$4)
       LIMIT 1 RETURNING *`, [account, worldId, name, cityId])).rows[0];
    const config = { ...DEFAULTS, ...(await db.query('SELECT config FROM worlds WHERE id=$1', [worldId])).rows[0].config };
    const w: World = { db, config, rng: Math.random, requestId: null as any };
    await transfer(w, worldId, 'starting.cash', system('starting_cash'), wallet(c.id), config.startingCash);
    await db.query(`INSERT INTO audit_logs(account_id, character_id, world_id, action) VALUES ($1,$2,$3,'character.created')`, [account, c.id, worldId]);
    await db.query(`INSERT INTO game_events(world_id, city_id, actor_character_id, event_type, visibility, payload)
      VALUES ($1,$2,$3,'character.created','public',$4)`, [worldId, c.city_id, c.id, { text: `🆕 ${name} arrived in town` }]);
    const city = (await db.query('SELECT name FROM cities WHERE id=$1', [c.city_id])).rows[0].name;
    return renderCommandText(`👋 Welcome to ${city}, ${name}! You have ${config.startingCash}. Try [[look]], [[hustle]], [[jobs]] or [[help]]`);
  });
}

export async function handleMessage(pool: pg.Pool, worldId: string, m: Message, options: Options & { cityId?: string } = {}): Promise<Reply> {
  if (!m.text.trim().startsWith('?')) return null; // ordinary chatter
  const joining = /^\?join(?:\s+(.*))?$/i.exec(m.text.trim());
  if (joining) {
    const text = await join(pool, worldId, m, (joining[1] ?? '').trim(), options.cityId ?? null);
    return { text, private: false, action: 'player.join', ok: text.startsWith('👋') };
  }
  const who = (await pool.query('SELECT account_id FROM platform_identities WHERE provider=$1 AND provider_user_id=$2', [m.provider, m.userId])).rows[0];
  if (!who) return { text: renderCommandText('👤 No character yet. [[join]] <name>'), private: false, action: 'player.join', ok: false };
  const result = await execute(pool, { accountId: who.account_id, worldId, input: m.text, requestId: stableId(m.provider, m.messageId) }, options);
  const cityId=options.cityId??(await pool.query('SELECT city_id FROM characters WHERE account_id=$1 AND world_id=$2',[who.account_id,worldId])).rows[0]?.city_id;
  // Rendering metadata is optional; a committed command must still receive its reply.
  const catalog=cityId?await loadCatalog(pool,worldId,cityId).catch(e=>{console.warn('Catalogue unavailable',e.message);return EMPTY_CATALOG;}):EMPTY_CATALOG;
  return { text: toText(result,undefined,catalog), private: (!!result.action&&PRIVATE.has(result.action)) || (result.success&&result.action==='shop.buy'&&result.data.key==='seeds'), action: result.action ?? 'help.unknown', ok: result.success, ...(!result.success?{errorCode:result.error.code}:{}), visual: presentation(result,catalog) };
}
