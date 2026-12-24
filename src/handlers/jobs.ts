import { GameError } from '../errors.ts';
import { one, all, audit, emit, between, transfer, system, wallet, grantXp, type Ctx, type Params } from '../core.ts';
import { effect, holdsContraband } from '../gear.ts';

export async function jobs(ctx: Ctx) {
  return { jobs: await all(ctx.db, `SELECT job_key AS key, title, base_pay_minor AS pay, min_level AS level
    FROM job_definitions WHERE world_id=$1 AND active ORDER BY min_level, title`, [ctx.character.world_id]) };
}

const current = (ctx: Ctx) => one(ctx.db,
  `SELECT e.id, j.job_key, j.title, j.base_pay_minor AS pay, j.career_type FROM employment_records e
   JOIN job_definitions j ON j.id=e.job_id WHERE e.character_id=$1 AND e.status='active'`, [ctx.character.id]);

export async function apply(ctx: Ctx, p: Params) {
  const c = ctx.character;
  const j = await one(ctx.db, `SELECT * FROM job_definitions WHERE world_id=$1 AND active AND job_key=lower($2)`, [c.world_id, p.job]);
  if (!j) throw new GameError('JOB_NOT_FOUND');
  if (await current(ctx)) throw new GameError('ALREADY_EMPLOYED');
  if (c.level < j.min_level) throw new GameError('LEVEL_TOO_LOW', { required: j.min_level });
  if (j.career_type === 'police' && (await holdsContraband(ctx, c.id))) throw new GameError('HAS_CONTRABAND');
  await ctx.db.query('INSERT INTO employment_records(character_id, job_id) VALUES ($1,$2)', [c.id, j.id]);
  if (j.career_type === 'police') {
    await ctx.db.query(
      `INSERT INTO police_officers(department_id, character_id) SELECT id, $2 FROM police_departments WHERE city_id=$1
       ON CONFLICT (department_id, character_id) DO UPDATE SET status='active'`, [c.city_id, c.id]);
    await ctx.db.query(`INSERT INTO inventory_stacks(character_id, item_id, quantity)
      SELECT $1, id, 1 FROM items WHERE world_id=$2 AND item_key='baton' ON CONFLICT DO NOTHING`, [c.id, c.world_id]);
  }
  await audit(ctx, c, 'job.apply', j.id, { job: j.job_key });
  await emit(ctx, c, 'job.hired', `💼 ${c.name} was hired as ${j.title}`, 'public');
  return { title: j.title, career:j.career_type };
}

export async function quit(ctx: Ctx) {
  const c = ctx.character, job = await current(ctx);
  if (!job) throw new GameError('NOT_EMPLOYED');
  await ctx.db.query(`UPDATE employment_records SET status='ended', ended_at=now() WHERE id=$1`, [job.id]);
  await ctx.db.query(`UPDATE police_officers SET status='dismissed' WHERE character_id=$1`, [c.id]);
  // Police-issue equipment goes back.
  await ctx.db.query(`DELETE FROM equipment_slots q USING items i WHERE i.id=q.item_id AND i.metadata ? 'police' AND q.character_id=$1`, [c.id]);
  await ctx.db.query(`DELETE FROM inventory_stacks s USING items i WHERE i.id=s.item_id AND i.metadata ? 'police' AND s.character_id=$1`, [c.id]);
  await audit(ctx, c, 'job.quit', job.id, { job: job.job_key });
  return { title: job.title };
}

export async function work(ctx: Ctx) {
  const c = ctx.character, job = await current(ctx);
  if (!job) throw new GameError('NOT_EMPLOYED');
  if (job.career_type === 'dealer') throw new GameError('USE_DEAL');
  const e = await effect(ctx, c.id);
  if (e?.item_key === 'halo' && !e.boosting && e.blocked) throw new GameError('TOO_GROGGY');
  const pay = job.pay + between(ctx.rng, 0, Math.floor(job.pay / 4));
  await transfer(ctx, c.world_id, 'salary', system('payroll'), wallet(c.id), pay);
  const xp = await grantXp(ctx, c.id, 20);
  await emit(ctx, c, 'job.completed', `💼 Shift done as ${job.title}: +${pay}`);
  return { title: job.title, pay, xp: 20, ...xp };
}
