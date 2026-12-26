import { GameError } from '../errors.ts';
import { one, all, audit, emit, between, transfer, system, wallet, grantXp, type Ctx, type Params } from '../core.ts';
import { effect, holdsContraband, gear, wearShiftKit } from '../gear.ts';
import { careerSkill, careerBonus, getSkill, learn } from '../skills.ts';

export async function jobs(ctx: Ctx) {
  const entries = await all(ctx.db, `SELECT job_key AS key, title, base_pay_minor AS pay, min_level AS level
    FROM job_definitions WHERE world_id=$1 AND active ORDER BY min_level, title`, [ctx.character.world_id]);
  return { jobs: entries.map(j=>({...j,skill:careerSkill(j.key)})) };
}

const current = (ctx: Ctx) => one(ctx.db,
  `SELECT e.id, j.job_key, j.title, j.base_pay_minor AS pay, j.career_type FROM employment_records e
   JOIN job_definitions j ON j.id=e.job_id WHERE e.character_id=$1 AND e.status='active'`, [ctx.character.id]);

export async function apply(ctx: Ctx, p: Params) {
  const c = ctx.character;
  const j = await one(ctx.db, `SELECT * FROM job_definitions WHERE world_id=$1 AND active AND job_key=lower($2)`, [c.world_id, p.job]);
  if (!j) throw new GameError('JOB_NOT_FOUND');
  const previous=await current(ctx);
  if (previous?.job_key===j.job_key) throw new GameError('ALREADY_EMPLOYED');
  if (c.level < j.min_level) throw new GameError('LEVEL_TOO_LOW', { required: j.min_level });
  if (j.career_type === 'police' && (await holdsContraband(ctx, c.id))) throw new GameError('HAS_CONTRABAND');
  if (previous) await quit(ctx); // atomic switch; failed applications keep the old job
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
  return { title: j.title, career:j.career_type, previous:previous?.title ?? null };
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

const shiftTasks:Record<string,string[]> = {
  dj:['Mixed a club set','Hosted a neighbourhood music night'],
  designer:['Finished a poster commission','Designed a shop sign'],
  reporter:['Filed a neighbourhood story','Interviewed a local business owner'],
  chef:['Handled the lunch rush','Prepared a dinner service'],
  developer:['Fixed a checkout bug','Delivered a website update'],
  medic:['Completed a clinic shift','Helped the community health desk'],
  courier:['Delivered parcels','Ran errands for local shops'],
  clerk:['Served customers','Restocked the shelves'],
  mechanic:['Finished a repair','Serviced a vehicle'],
  teacher:['Taught a class','Helped students with an assignment'],
  entrepreneur:['Managed a storefront','Negotiated a supplier contract','Helped a local business expand'],
  producer:['Coordinated a film shoot','Produced a neighbourhood showcase','Completed an event commission'],
  politician:['Hosted a public meeting','Reviewed a neighbourhood proposal','Helped resolve a constituent request'],
  police:['Completed a beat patrol','Processed case paperwork'],
};
export async function work(ctx: Ctx) {
  const c = ctx.character, job = await current(ctx);
  if (!job) throw new GameError('NOT_EMPLOYED');
  if (job.career_type === 'dealer') throw new GameError('USE_DEAL');
  const e = await effect(ctx, c.id);
  if (e?.item_key === 'halo' && !e.boosting && e.blocked) throw new GameError('TOO_GROGGY');
  const key=careerSkill(job.job_key), prior=await getSkill(ctx,key);
  const kitBonus=(await gear(ctx,c.id)).payBonus;
  const bonus=careerBonus(prior.level)+kitBonus;
  const pay = Math.floor((job.pay + between(ctx.rng, 0, Math.floor(job.pay / 4))) * (100+bonus)/100);
  const skill=await learn(ctx,key,ctx.config.careerSkillXp);
  const tasks=shiftTasks[job.job_key]??['Finished a shift'];
  const task=tasks[between(ctx.rng,0,tasks.length-1)];
  await transfer(ctx, c.world_id, 'salary', system('payroll'), wallet(c.id), pay);
  if(kitBonus)await wearShiftKit(ctx,c.id);
  const xp = await grantXp(ctx, c.id, 20);
  await emit(ctx, c, 'job.completed', `💼 Shift done as ${job.title}: +${pay}`);
  return { title: job.title, task, pay, xp: 20, skill, bonus, kitBonus, ...xp };
}
