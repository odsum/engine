BEGIN;
-- Existing worlds: no reset or destructive changes. Only command activity counts,
-- not background event polling or character updated_at (also touched by NPCs).
ALTER TABLE characters ADD COLUMN IF NOT EXISTS last_played_at timestamptz;
ALTER TABLE cities ADD COLUMN IF NOT EXISTS npc_next_at timestamptz;
CREATE INDEX IF NOT EXISTS characters_recent_city_idx ON characters(world_id,city_id,last_played_at) WHERE status='active';

-- Same deterministic identifiers as seed.ts, so newly seeded and upgraded worlds agree.
WITH definitions(job_key,title,career_type,pay,lvl) AS (VALUES
  ('dj','Club DJ','contract',55,1),('designer','Graphic Designer','self_employed',55,1),
  ('reporter','City Reporter','contract',55,1),('chef','Kitchen Chef','shift',55,1),
  ('developer','Software Developer','contract',75,2),('medic','Community Medic','shift',75,2)
), hashed AS (
 SELECT w.id AS world_id,d.*,encode(digest(w.id::text||'|job|'||d.job_key,'sha256'),'hex') AS h
 FROM worlds w CROSS JOIN definitions d
)
INSERT INTO job_definitions(id,world_id,job_key,title,career_type,base_pay_minor,min_level)
SELECT (substr(h,1,8)||'-'||substr(h,9,4)||'-4'||substr(h,14,3)||'-8'||substr(h,18,3)||'-'||substr(h,21,12))::uuid,
 world_id,job_key,title,career_type,pay,lvl FROM hashed ON CONFLICT DO NOTHING;

WITH definitions(mkey,title,boss,place,reward,xp,lvl,skill) AS (VALUES
 ('poster','Block Party Poster','Mae "The Tailor"','pawn',65,35,1,'creative'),
 ('dj_set','Diner DJ Set','Mama Rosalia','diner',65,35,1,'creative'),
 ('city_story','Neighbourhood Feature','Sal the Clerk','grocery',60,35,1,'communication'),
 ('kitchen','Lunch Rush','Mama Rosalia','diner',60,35,1,'hospitality'),
 ('tech_support','Fix the Till','Vince "The Wrench"','garage',90,45,2,'technology')
), hashed AS (
 SELECT c.world_id,c.slug,d.*,b.id AS destination,
 encode(digest((CASE WHEN c.slug='port-vale' THEN c.world_id ELSE c.id END)::text||'|mission|'||d.mkey,'sha256'),'hex') AS h
 FROM cities c CROSS JOIN definitions d JOIN businesses b ON b.city_id=c.id AND b.business_key=d.place
)
INSERT INTO hustle_templates(id,world_id,template_key,title_template,description_template,mission_type,item_id,min_quantity,max_quantity,base_reward_minor,xp_reward,reputation_reward,recommended_level,time_limit_seconds,config)
SELECT (substr(h,1,8)||'-'||substr(h,9,4)||'-4'||substr(h,14,3)||'-8'||substr(h,18,3)||'-'||substr(h,21,12))::uuid,
 world_id,CASE WHEN slug='port-vale' THEN mkey ELSE mkey||'@'||slug END,title,boss||' needs a hand','errand',NULL,1,1,reward,xp,1,lvl,900,
 jsonb_build_object('boss',boss,'to',destination,'heat',0,'skill',skill)
FROM hashed ON CONFLICT DO NOTHING;
COMMIT;
