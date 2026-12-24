// A pretend chat room in your terminal. Type "alice: ?join Alice", then "alice: ?look".
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import pg from 'pg';
import { seed } from './seed.ts';
import { tick } from './tick.ts';
import { handleMessage } from './chat.ts';
import { deliverEvents } from './events.ts';

const pool = new pg.Pool({ database: process.env.PGDATABASE ?? 'city' });

// Apply any migration not yet recorded.
await pool.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)');
const dir = new URL('../db/', import.meta.url);
for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
  if ((await pool.query('SELECT 1 FROM schema_migrations WHERE name=$1', [f])).rowCount) continue;
  await pool.query(readFileSync(new URL(f, dir), 'utf8'));
  await pool.query('INSERT INTO schema_migrations VALUES ($1)', [f]);
}
const world = await seed(pool);
const flush = () => deliverEvents(pool, world, 'console', (d) => console.log(d.room ? `[room] ${d.text}` : `[to ${d.to.join(', ')}] ${d.text}`));
const beat = async () => { await tick(pool, world); await flush(); };
await beat();
const timer = setInterval(() => beat().catch(console.error), 30_000);

console.log('Port Vale is open. Format: <user>: ?command   (Ctrl+D to quit)');
for await (const line of createInterface({ input: process.stdin })) {
  const at = line.indexOf(':');
  if (at < 1) { console.log('Format: <user>: ?command'); continue; }
  const userId = line.slice(0, at).trim();
  const reply = await handleMessage(pool, world, { provider: 'console', userId, messageId: randomUUID(), text: line.slice(at + 1).trim() });
  if (reply) console.log(`${reply.private ? `[to ${userId}]` : `[room → ${userId}]`} ${reply.text}`);
  await flush();
}
clearInterval(timer);
await pool.end();
