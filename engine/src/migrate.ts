import { readFileSync, readdirSync } from 'node:fs';
import type pg from 'pg';

// Apply any migration not yet recorded.
export async function migrate(pool: pg.Pool) {
  await pool.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)');
  const dir = new URL('../db/', import.meta.url);
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    if ((await pool.query('SELECT 1 FROM schema_migrations WHERE name=$1', [f])).rowCount) continue;
    await pool.query(readFileSync(new URL(f, dir), 'utf8'));
    await pool.query('INSERT INTO schema_migrations VALUES ($1)', [f]);
  }
}
