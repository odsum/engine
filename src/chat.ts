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
  nickname?: string; // authenticated adapter's current display nickname, never identity
};
export type Reply = { text: string; private: boolean; action: string; ok: boolean; errorCode?: string; visual?: Visual; welcome?:string } | null;

// Replies with personal data should go to the player, not the whole room.
const PRIVATE = new Set(['trade.gift','trade.transfer','trade.item','trade.offer','trade.list','trade.accept','trade.cancel','training.list','training.train','estate.list','estate.buy','estate.collect','estate.sell','estate.finance','estate.pay','estate.home','estate.select','estate.travel','estate.deposit','estate.withdraw','estate.store','estate.take','estate.security','estate.alarm','estate.patrol','hospital.status','hospital.treat','police.court','power.career','power.event','power.vote','profile.get', 'inventory.list', 'police.cases', 'police.investigate', 'crew.info', 'help.get', 'help.full', 'police.patrol', 'grow.start', 'gear.list', 'street.deal', 'stash.list', 'stash.put', 'stash.take', 'bank.balance', 'bank.deposit', 'bank.withdraw', 'skills.list', 'grow.list', 'grow.plant', 'grow.harvest', 'grow.abandon']);

export const sessionNick = (value:unknown) => typeof value==='string' && /^[A-Za-z0-9_. -]{1,32}$/.test(value.trim()) ? value.trim() : null;
export async function syncNickname(pool:pg.Pool|import('./db.ts').Db,worldId:string,provider:string,userId:string,value:unknown){
  const nick=sessionNick(value);
  if(!nick)return;
  await pool.query(`UPDATE characters c SET session_nick=$4 FROM platform_identities p
    WHERE c.account_id=p.account_id AND c.world_id=$1 AND p.provider=$2 AND p.provider_user_id=$3
    AND c.session_nick IS DISTINCT FROM $4 AND c.status<>'deleted'`,[worldId,provider,userId,nick]);
}
async function join(pool: pg.Pool, worldId: string, m: Message, name: string, cityId: string | null): Promise<string> {
  const native=m.provider==='stumblechat';
  if (!(native?/^[a-z0-9_.-]{2,32}$/i:/^[A-Za-z][A-Za-z0-9 _-]{1,19}$/).test(name)) return '⚠️ A valid registered account is required';
  return transaction(pool, async (db) => {
    await lockWorld(db, worldId);
    const found = (await db.query('SELECT account_id FROM platform_identities WHERE provider=$1 AND provider_user_id=$2', [m.provider, m.userId])).rows[0];
    const account = found?.account_id ?? stableId('account', m.provider, m.userId);
    if ((await db.query('SELECT 1 FROM characters WHERE account_id=$1 AND world_id=$2', [account, worldId])).rowCount) return renderCommandText('👤 You already have a character. Try [[me]]');
    if ((await db.query('SELECT 1 FROM characters WHERE world_id=$1 AND lower(name)=lower($2)', [worldId, name])).rowCount) {
      if(!native)return '🏷️ That name is taken';
      // Older custom names may coincide with a new platform username.
      name=m.userId+'-'+account.slice(0,8);
    }
    const displayed=native?(sessionNick(m.nickname)||m.userId):name;
    if (!found) {
      await db.query('INSERT INTO player_accounts(id, global_player_code) VALUES ($1,$2)', [account, `P${account.replaceAll('-', '').slice(0, 20)}`]);
      await db.query('INSERT INTO platform_identities(account_id, provider, provider_user_id, verified_at) VALUES ($1,$2,$3,now())', [account, m.provider, m.userId]);
    }
    const c = (await db.query(
      `INSERT INTO characters(account_id, world_id, city_id, district_id, name, session_nick)
       SELECT $1, $2, d.city_id, d.id, $3, $5 FROM districts d WHERE d.world_id=$2 AND d.slug='market' AND ($4::uuid IS NULL OR d.city_id=$4)
       LIMIT 1 RETURNING *`, [account, worldId, name, cityId, native?displayed:null])).rows[0];
    const config = { ...DEFAULTS, ...(await db.query('SELECT config FROM worlds WHERE id=$1', [worldId])).rows[0].config };
    const w: World = { db, config, rng: Math.random, requestId: null as any };
    await transfer(w, worldId, 'starting.cash', system('starting_cash'), wallet(c.id), config.startingCash);
    await db.query(`INSERT INTO audit_logs(account_id, character_id, world_id, action) VALUES ($1,$2,$3,'character.created')`, [account, c.id, worldId]);
    await db.query(`INSERT INTO game_events(world_id, city_id, actor_character_id, event_type, visibility, payload)
      VALUES ($1,$2,$3,'character.created','public',$4)`, [worldId, c.city_id, c.id, { text: `🆕 ${displayed} rolled into town` }]);
    const city = (await db.query('SELECT COALESCE(display_alias,name) AS name FROM cities WHERE id=$1', [c.city_id])).rows[0].name;
    return renderCommandText(`👋 Welcome to ${city}, ${displayed}! You have ${config.startingCash}. Try [[look]], [[hustle]], [[jobs]] or [[help]]`);
  });
}

export async function handleMessage(pool: pg.Pool, worldId: string, m: Message, options: Options & { cityId?: string } = {}): Promise<Reply> {
  if (!m.text.trim().startsWith('?')) return null; // ordinary chatter
  const joining = /^\?join(?:\s+(.*))?$/i.exec(m.text.trim());
  const autoHustle = /^\?hustle(?:\s+list)?$/i.test(m.text.trim());
  let who = (await pool.query('SELECT account_id FROM platform_identities WHERE provider=$1 AND provider_user_id=$2', [m.provider, m.userId])).rows[0];
  const existing=who&& (await pool.query("SELECT 1 FROM characters WHERE account_id=$1 AND world_id=$2 AND status<>'deleted'",[who.account_id,worldId])).rowCount;
  let welcome:string|undefined;
  if(m.provider==='stumblechat'&&m.nickname)await syncNickname(pool,worldId,m.provider,m.userId,m.nickname);
  if (joining || autoHustle && !existing) {
    const name=m.provider==='stumblechat' ? m.userId : (joining?.[1] ?? m.userId).trim();
    const text = await join(pool, worldId, m, name, options.cityId ?? null);
    const created=text.startsWith('👋');
    if(created) welcome=text+'\n'+renderCommandText('Start: [[hustle]] · [[gig]] <id> · [[go]] <district> · [[jobs]] · [[work]] · [[help]].');
    if(joining||!created)return {text,private:false,action:'player.join',ok:created,...(welcome?{welcome}:{})};
    who=(await pool.query('SELECT account_id FROM platform_identities WHERE provider=$1 AND provider_user_id=$2',[m.provider,m.userId])).rows[0];
  }
  if (!who || !existing && !welcome) return { text: renderCommandText('👤 Enter the city with [[join]] or [[hustle]].'), private: false, action: 'player.join', ok: false };
  const result = await execute(pool, { accountId: who.account_id, worldId, input: m.text, requestId: stableId(m.provider, m.messageId) }, options);
  const cityId=options.cityId??(await pool.query('SELECT city_id FROM characters WHERE account_id=$1 AND world_id=$2',[who.account_id,worldId])).rows[0]?.city_id;
  // Rendering metadata is optional; a committed command must still receive its reply.
  const catalog=cityId?await loadCatalog(pool,worldId,cityId).catch(e=>{console.warn('Catalogue unavailable',e.message);return EMPTY_CATALOG;}):EMPTY_CATALOG;
  return { text: toText(result,undefined,catalog), private: (!!result.action&&PRIVATE.has(result.action)) || (result.success&&result.action==='shop.buy'&&result.data.key==='seeds'), action: result.action ?? 'help.unknown', ok: result.success, ...(!result.success?{errorCode:result.error.code}:{}), visual: presentation(result,catalog), ...(welcome?{welcome}:{}) };
}
