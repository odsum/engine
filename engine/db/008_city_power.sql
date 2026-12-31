BEGIN;
-- Additive upgrade: records survive restarts; no existing balances or XP change.
CREATE TABLE IF NOT EXISTS city_challenges (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  city_id uuid NOT NULL REFERENCES cities(id) ON DELETE CASCADE,
  window_start timestamptz NOT NULL,
  theme text NOT NULL,
  UNIQUE(city_id,window_start)
);
CREATE TABLE IF NOT EXISTS city_challenge_claims (
  challenge_id bigint NOT NULL REFERENCES city_challenges(id) ON DELETE CASCADE,
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  window_start timestamptz NOT NULL,
  PRIMARY KEY(challenge_id,character_id),
  UNIQUE(character_id,window_start)
);
-- Weekly in-game elections, no administrative or financial privileges.
CREATE TABLE IF NOT EXISTS city_election_candidates (
  city_id uuid NOT NULL REFERENCES cities(id) ON DELETE CASCADE,
  round_start timestamptz NOT NULL,
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  PRIMARY KEY(city_id,round_start,character_id),
  UNIQUE(round_start,character_id)
);
CREATE TABLE IF NOT EXISTS city_election_votes (
  city_id uuid NOT NULL,
  round_start timestamptz NOT NULL,
  voter_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  candidate_id uuid NOT NULL,
  PRIMARY KEY(city_id,round_start,voter_id),
  UNIQUE(round_start,voter_id),
  FOREIGN KEY(city_id,round_start,candidate_id) REFERENCES city_election_candidates(city_id,round_start,character_id) ON DELETE CASCADE,
  CHECK(voter_id<>candidate_id)
);
CREATE INDEX IF NOT EXISTS characters_city_xp_idx ON characters(world_id,city_id,experience DESC);
WITH definitions(job_key,title,career_type,pay,lvl) AS (VALUES
  ('politician','City Councillor','appointment',75,2),
  ('entrepreneur','Small Business Manager','self_employed',75,2),
  ('producer','Creative Producer','contract',75,2)
), hashed AS (SELECT w.id AS world_id,d.*,encode(digest(w.id::text||'|job|'||d.job_key,'sha256'),'hex') AS h FROM worlds w CROSS JOIN definitions d)
INSERT INTO job_definitions(id,world_id,job_key,title,career_type,base_pay_minor,min_level)
SELECT (substr(h,1,8)||'-'||substr(h,9,4)||'-4'||substr(h,14,3)||'-8'||substr(h,18,3)||'-'||substr(h,21,12))::uuid,
world_id,job_key,title,career_type,pay,lvl FROM hashed ON CONFLICT DO NOTHING;
COMMIT;
