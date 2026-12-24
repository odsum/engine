// A pretend chat room in your terminal. Type "alice: ?join Alice", then "alice: ?look".
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { migrate } from './migrate.ts';
import { seed } from './seed.ts';
import { tick } from './tick.ts';
import { handleMessage } from './chat.ts';
import { deliverEvents } from './events.ts';

const envFile=fileURLToPath(new URL('../.env',import.meta.url));
if(existsSync(envFile))process.loadEnvFile(envFile);
const pool = new pg.Pool({ database: process.env.PGDATABASE ?? 'city' });

await migrate(pool);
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
