BEGIN;
ALTER TABLE characters DROP CONSTRAINT IF EXISTS characters_status_check;
ALTER TABLE characters ADD CONSTRAINT characters_status_check CHECK(status IN ('active','jailed','hospitalized','inactive','deleted'));
ALTER TABLE jail_records ADD COLUMN IF NOT EXISTS court_phase text NOT NULL DEFAULT 'summary' CHECK(court_phase IN ('summary','pending','convicted','dismissed'));
ALTER TABLE jail_records ADD COLUMN IF NOT EXISTS hearing_at timestamptz;
ALTER TABLE jail_records ADD COLUMN IF NOT EXISTS evidence_score integer NOT NULL DEFAULT 0 CHECK(evidence_score BETWEEN 0 AND 100);
ALTER TABLE jail_records ADD COLUMN IF NOT EXISTS deferred_fine_minor bigint NOT NULL DEFAULT 0 CHECK(deferred_fine_minor>=0);
CREATE TABLE IF NOT EXISTS hospital_stays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK(reason IN ('shot','knockout')),
  admitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  release_at timestamptz NOT NULL,
  treatment_used boolean NOT NULL DEFAULT false,
  discharged_at timestamptz,
  CHECK(release_at>=admitted_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS hospital_one_active ON hospital_stays(character_id) WHERE discharged_at IS NULL;
COMMIT;
