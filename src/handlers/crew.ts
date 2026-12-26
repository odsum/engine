import { remember } from '../relationships.ts';
import { renderCommandText } from '../command-text.ts';
// Organizations (player crews).
import { GameError } from '../errors.ts';
import { one, all, emit, audit, balance, transfer, wallet, system, type Ctx, type Params } from '../core.ts';

const membership = (ctx: Ctx, characterId = ctx.character.id) => one(ctx.db,
  `SELECT o.id, o.name, r.role_key AS role, r.permissions FROM organization_members m
   JOIN organizations o ON o.id=m.organization_id JOIN organization_roles r ON r.id=m.role_id
   WHERE m.character_id=$1 AND m.status='active' AND o.status='active'`, [characterId]);

async function need(ctx: Ctx, permission?: string) {
  const m = await membership(ctx);
  if (!m) throw new GameError('NOT_IN_CREW');
  if (permission && !m.permissions.includes(permission)) throw new GameError('FORBIDDEN', { reason: 'leader only' });
  return m;
}

const funds = (id: string) => ({ kind: 'organization' as const, key: id });

async function note(ctx: Ctx, orgId: string, action: string, text: string) {
  await audit(ctx, ctx.character, action, orgId);
  await emit(ctx, ctx.character, action, text, 'organization_private', { organizationId: orgId });
}

export async function create(ctx: Ctx, p: Params) {
  const c = ctx.character;
  if (await membership(ctx)) throw new GameError('ALREADY_IN_CREW');
  if (p.name.length > 30) throw new GameError('INVALID_ARGUMENT', { parameter: 'name' });
  if (await one(ctx.db, 'SELECT 1 FROM organizations WHERE world_id=$1 AND lower(name)=lower($2)', [c.world_id, p.name]))
    throw new GameError('NAME_TAKEN');
  const o = await one(ctx.db, `INSERT INTO organizations(world_id, city_id, name, organization_type, founder_character_id)
    VALUES ($1,$2,$3,'crew',$4) RETURNING id`, [c.world_id, c.city_id, p.name, c.id]);
  await ctx.db.query(`INSERT INTO organization_roles(organization_id, role_key, permissions)
    VALUES ($1,'leader','{invite,kick,withdraw}'),($1,'member','{}')`, [o.id]);
  await ctx.db.query(`INSERT INTO organization_members(organization_id, character_id, role_id)
    SELECT $1,$2,id FROM organization_roles WHERE organization_id=$1 AND role_key='leader'`, [o.id, c.id]);
  await transfer(ctx, c.world_id, 'crew.create', wallet(c.id), system('fees'), ctx.config.crewCreateCost);
  await audit(ctx, c, 'organization.created', o.id);
  await emit(ctx, c, 'organization.created', `🏴 ${c.name} founded the crew ${p.name}`, 'public');
  return { name: p.name };
}

async function byName(ctx: Ctx, name: string) {
  const t = await one(ctx.db, `SELECT c.id, c.name FROM characters c JOIN player_accounts a ON a.id=c.account_id
    WHERE c.world_id=$1 AND lower(c.name)=lower($2) AND NOT a.is_npc`, [ctx.character.world_id, name]);
  if (!t) throw new GameError('PLAYER_NOT_FOUND');
  return t;
}

export async function invite(ctx: Ctx, p: Params) {
  const m = await need(ctx, 'invite'), t = await byName(ctx, p.player);
  if (await membership(ctx, t.id)) throw new GameError('ALREADY_IN_CREW');
  await ctx.db.query(`INSERT INTO organization_members(organization_id, character_id, role_id, status)
    SELECT $1,$2,id,'invited' FROM organization_roles WHERE organization_id=$1 AND role_key='member'
    ON CONFLICT (organization_id, character_id) DO UPDATE SET status='invited', role_id=EXCLUDED.role_id`, [m.id, t.id]);
  await emit(ctx, { ...ctx.character, id: t.id }, 'organization.invited', renderCommandText(`✉️ You are invited to ${m.name}. [[crew]] join ${m.name}`));
  return { player: t.name, crew: m.name };
}

export async function join(ctx: Ctx, p: Params) {
  if (await membership(ctx)) throw new GameError('ALREADY_IN_CREW');
  const o = await one(ctx.db, `SELECT o.id, o.name,o.founder_character_id FROM organizations o JOIN organization_members m ON m.organization_id=o.id
    WHERE m.character_id=$1 AND m.status='invited' AND o.status='active' AND lower(o.name)=lower($2)`, [ctx.character.id, p.name]);
  if (!o) throw new GameError('NO_INVITE');
  await ctx.db.query(`UPDATE organization_members SET status='active', joined_at=now() WHERE organization_id=$1 AND character_id=$2`,
    [o.id, ctx.character.id]);
  if(o.founder_character_id)await remember(ctx,o.founder_character_id,ctx.character.id,'crew');
  await note(ctx, o.id, 'organization.joined', `🤝 ${ctx.character.name} joined ${o.name}`);
  return { name: o.name };
}

export async function leave(ctx: Ctx) {
  const m = await need(ctx);
  await ctx.db.query(`UPDATE organization_members SET status='left' WHERE organization_id=$1 AND character_id=$2`,
    [m.id, ctx.character.id]);
  if (m.role === 'leader') {
    // Hand over to the longest-serving member, or disband an empty crew.
    const next = await one(ctx.db, `SELECT character_id FROM organization_members WHERE organization_id=$1 AND status='active'
      ORDER BY joined_at LIMIT 1`, [m.id]);
    if (next) {
      await ctx.db.query(`UPDATE organization_members SET role_id=(SELECT id FROM organization_roles
        WHERE organization_id=$1 AND role_key='leader') WHERE organization_id=$1 AND character_id=$2`, [m.id, next.character_id]);
    } else {
      // The last one out takes the shared cash.
      const left = await balance(ctx, ctx.character.world_id, funds(m.id));
      await transfer(ctx, ctx.character.world_id, 'crew.disband', funds(m.id), wallet(ctx.character.id), left);
      await ctx.db.query(`UPDATE organizations SET status='disbanded' WHERE id=$1`, [m.id]);
    }
  }
  await note(ctx, m.id, 'organization.left', `👋 ${ctx.character.name} left ${m.name}`);
  return { name: m.name };
}

export async function kick(ctx: Ctx, p: Params) {
  const m = await need(ctx, 'kick'), t = await byName(ctx, p.player);
  if (t.id === ctx.character.id) throw new GameError('INVALID_ARGUMENT', { reason: renderCommandText('use [[crew]] leave') });
  const r = await ctx.db.query(`UPDATE organization_members SET status='removed' WHERE organization_id=$1 AND character_id=$2 AND status='active'`,
    [m.id, t.id]);
  if (!r.rowCount) throw new GameError('PLAYER_NOT_FOUND');
  await note(ctx, m.id, 'organization.removed', `🥾 ${t.name} was removed from ${m.name}`);
  return { player: t.name };
}

export async function info(ctx: Ctx) {
  const m = await need(ctx);
  const members = await all(ctx.db, `SELECT c.name, r.role_key AS role FROM organization_members om
    JOIN characters c ON c.id=om.character_id JOIN organization_roles r ON r.id=om.role_id
    WHERE om.organization_id=$1 AND om.status='active' ORDER BY r.role_key, c.name`, [m.id]);
  return { name: m.name, members, funds: await balance(ctx, ctx.character.world_id, funds(m.id)) };
}

export async function donate(ctx: Ctx, p: Params) {
  const m = await need(ctx);
  await transfer(ctx, ctx.character.world_id, 'crew.donate', wallet(ctx.character.id), funds(m.id), p.amount);
  await note(ctx, m.id, 'organization.donation', `💰 ${ctx.character.name} donated ${p.amount}`);
  return { amount: p.amount, name: m.name };
}

export async function take(ctx: Ctx, p: Params) {
  const m = await need(ctx, 'withdraw');
  await transfer(ctx, ctx.character.world_id, 'crew.withdraw', funds(m.id), wallet(ctx.character.id), p.amount);
  await note(ctx, m.id, 'organization.withdrawal', `💸 ${ctx.character.name} withdrew ${p.amount}`);
  return { amount: p.amount, name: m.name };
}
