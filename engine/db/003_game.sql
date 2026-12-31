BEGIN;
ALTER TABLE player_accounts ADD COLUMN is_npc boolean NOT NULL DEFAULT false;
ALTER TABLE game_events ADD COLUMN delivered_at timestamptz;
CREATE INDEX game_events_pending_idx ON game_events(world_id, id) WHERE delivered_at IS NULL;
ALTER TABLE police_cases ADD COLUMN code bigserial NOT NULL UNIQUE;
CREATE TABLE rate_limits (
  account_id uuid PRIMARY KEY REFERENCES player_accounts(id) ON DELETE CASCADE,
  window_start timestamptz NOT NULL,
  hits integer NOT NULL
);
ALTER TABLE crime_records DROP CONSTRAINT crime_records_outcome_check;
ALTER TABLE crime_records ADD CHECK (outcome IN ('success','partial','failed','interrupted','arrested'));
ALTER TABLE bank_robberies DROP CONSTRAINT bank_robberies_status_check;
ALTER TABLE bank_robberies ADD CHECK (status IN
  ('started','success','partial_success','failed','arrested','under_investigation','interrupted'));
ALTER TABLE job_applications DROP CONSTRAINT job_applications_character_id_job_id_status_key;
CREATE UNIQUE INDEX job_applications_one_pending ON job_applications(character_id, job_id) WHERE status='pending';
COMMIT;
