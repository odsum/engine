BEGIN;
-- Virtual game progression and time-based game plots (not a real-world cultivation model).
CREATE TABLE IF NOT EXISTS character_skills (
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  skill_key text NOT NULL,
  xp integer NOT NULL DEFAULT 0 CHECK (xp BETWEEN 0 AND 1000000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(character_id, skill_key)
);
CREATE TABLE IF NOT EXISTS grow_plots (
  code bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  district_id uuid NOT NULL REFERENCES districts(id) ON DELETE CASCADE,
  yield_units integer NOT NULL CHECK (yield_units BETWEEN 1 AND 10),
  planted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ready_at timestamptz NOT NULL,
  CHECK (ready_at >= planted_at)
);
CREATE INDEX IF NOT EXISTS grow_plots_owner_idx ON grow_plots(character_id, code);
-- Backfill existing worlds using precisely the same deterministic UUID as seed.ts.
WITH hashed AS (
  SELECT id AS world_id, encode(digest(id::text || '|item|seeds','sha256'),'hex') AS h FROM worlds
)
INSERT INTO items(id,world_id,item_key,name,category,base_value_minor,max_stack,metadata)
SELECT (substr(h,1,8)||'-'||substr(h,9,4)||'-4'||substr(h,14,3)||'-8'||substr(h,18,3)||'-'||substr(h,21,12))::uuid,
  world_id,'seeds','Kush Seeds','goods',25,999,'{"growSeed":true,"illegal":true,"level":2}'::jsonb
FROM hashed ON CONFLICT DO NOTHING;
INSERT INTO business_inventory(business_id,item_id,quantity,unit_price_minor)
SELECT b.id,i.id,20,25 FROM businesses b JOIN items i ON i.world_id=b.world_id AND i.item_key='seeds'
WHERE b.business_key='backroom'
ON CONFLICT DO NOTHING;
COMMIT;
