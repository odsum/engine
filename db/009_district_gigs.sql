BEGIN;
-- Backfill local starting gigs in existing cities; no character or mission resets.
WITH definitions(mkey,title,boss,place,reward,xp,lvl,skill) AS (VALUES
 ('downtown_dispatch','Downtown Dispatch','Dee the Mule','diner',60,35,1,'logistics'),
 ('office_errand','Office Errand','Dee the Mule','bank',55,35,1,'communication'),
 ('inventory_check','Inventory Check','Gus "The Broker"','hardware',65,40,1,'logistics')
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
