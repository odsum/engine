BEGIN;
-- Snapshot bail when sentenced; preserve previous sentences and their original price.
ALTER TABLE jail_records ADD COLUMN IF NOT EXISTS bail_minor bigint CHECK (bail_minor >= 0);
ALTER TABLE jail_records ADD COLUMN IF NOT EXISTS prior_offences integer NOT NULL DEFAULT 0 CHECK (prior_offences >= 0);
UPDATE jail_records j SET bail_minor =
  GREATEST(1, CEIL(j.sentence_seconds::numeric / GREATEST(1, COALESCE((w.config->>'jailSecondsPerStar')::int,60))))
  * COALESCE((w.config->>'bailPerStar')::int,150)
FROM characters c JOIN worlds w ON w.id=c.world_id
WHERE j.character_id=c.id AND j.bail_minor IS NULL;
CREATE INDEX IF NOT EXISTS jail_records_character_history_idx ON jail_records(character_id, started_at DESC);
COMMIT;
