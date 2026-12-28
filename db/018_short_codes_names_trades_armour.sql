BEGIN;
-- Display codes recycle independently of immutable history/ledger/event IDs.
CREATE TABLE short_code_cursor (
  kind text NOT NULL, scope uuid NOT NULL, last_code integer NOT NULL DEFAULT 0 CHECK(last_code BETWEEN 0 AND 100),
  PRIMARY KEY(kind,scope)
);
ALTER TABLE hustle_missions DROP CONSTRAINT hustle_missions_code_key, ALTER COLUMN code DROP DEFAULT;
ALTER TABLE police_cases DROP CONSTRAINT police_cases_code_key, ALTER COLUMN code DROP DEFAULT, ALTER COLUMN code DROP NOT NULL;
ALTER TABLE grow_plots DROP CONSTRAINT grow_plots_pkey, ALTER COLUMN code DROP IDENTITY IF EXISTS;
-- Reset live displays once on migration. Keep all accepted work and all police records.
-- If a legacy city has >100 active gigs, retire free offers first; refuse to invalidate accepted ones.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM hustle_missions WHERE status IN ('accepted','in_progress') GROUP BY city_id HAVING count(*)>100) THEN
   RAISE EXCEPTION 'More than 100 accepted gigs in a city; complete or expire some before migration';
 END IF;
 IF EXISTS(SELECT 1 FROM grow_plots GROUP BY character_id HAVING count(*)>100) THEN
   RAISE EXCEPTION 'More than 100 existing plots for one character; harvest or abandon some before migration';
 END IF;
END $$;
WITH ranked AS (
 SELECT id,row_number() OVER(PARTITION BY city_id ORDER BY (status IN ('accepted','in_progress')) DESC,created_at,id) n
 FROM hustle_missions WHERE status IN ('available','accepted','in_progress')
)
UPDATE hustle_missions m SET code=CASE WHEN r.n<=100 THEN r.n ELSE m.code END,
 status=CASE WHEN r.n>100 THEN 'expired' ELSE m.status END FROM ranked r WHERE r.id=m.id;
WITH ranked AS (
 SELECT id,row_number() OVER(PARTITION BY city_id ORDER BY opened_at,id) n FROM police_cases WHERE status IN ('open','active','review')
) UPDATE police_cases k SET code=CASE WHEN r.n<=100 THEN r.n ELSE NULL END FROM ranked r WHERE r.id=k.id;
WITH ranked AS (
 SELECT character_id,code,row_number() OVER(PARTITION BY character_id ORDER BY code) n FROM grow_plots
) UPDATE grow_plots p SET code=r.n FROM ranked r WHERE p.character_id=r.character_id AND p.code=r.code;
ALTER TABLE grow_plots ADD PRIMARY KEY(character_id,code), ADD CHECK(code BETWEEN 1 AND 100);
CREATE UNIQUE INDEX hustle_live_code ON hustle_missions(city_id,code) WHERE status IN ('available','accepted','in_progress');
CREATE UNIQUE INDEX police_live_code ON police_cases(city_id,code) WHERE status IN ('open','active','review') AND code IS NOT NULL;
INSERT INTO short_code_cursor(kind,scope,last_code)
SELECT 'gig',city_id,max(code)::int FROM hustle_missions WHERE status IN ('available','accepted','in_progress') GROUP BY city_id
UNION ALL SELECT 'case',city_id,COALESCE(max(code),0)::int FROM police_cases WHERE status IN ('open','active','review') GROUP BY city_id
UNION ALL SELECT 'plot',character_id,max(code)::int FROM grow_plots GROUP BY character_id;

ALTER TABLE player_tokens ADD COLUMN relay_reserved boolean NOT NULL DEFAULT false,
 ADD COLUMN claim_code_hash text, ADD COLUMN claim_code_expires_at timestamptz;
ALTER TABLE characters ADD COLUMN session_nick text CHECK(session_nick IS NULL OR char_length(session_nick) BETWEEN 1 AND 32),
 ADD COLUMN base_max_health integer NOT NULL DEFAULT 100 CHECK(base_max_health>0);
UPDATE characters SET base_max_health=max_health;
CREATE INDEX characters_nick_idx ON characters(world_id,city_id,lower(session_nick));

CREATE TABLE player_trade_offers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 world_id uuid NOT NULL REFERENCES worlds(id), city_id uuid NOT NULL REFERENCES cities(id),
 seller_id uuid NOT NULL REFERENCES characters(id), buyer_id uuid REFERENCES characters(id),
 item_id uuid NOT NULL REFERENCES items(id), quantity integer NOT NULL CHECK(quantity>0),
 price_minor bigint NOT NULL CHECK(price_minor>0), code integer NOT NULL CHECK(code BETWEEN 1 AND 100),
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','accepted','cancelled','expired')),
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL DEFAULT 'infinity',
 condition_percent integer NOT NULL CHECK(condition_percent BETWEEN 0 AND 100), item_metadata jsonb NOT NULL DEFAULT '{}',
 CHECK(seller_id<>buyer_id)
);
CREATE TABLE market_purchases (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), offer_id uuid NOT NULL REFERENCES player_trade_offers(id),buyer_id uuid NOT NULL REFERENCES characters(id),price_minor bigint NOT NULL CHECK(price_minor>0),purchased_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX trade_live_item ON player_trade_offers(seller_id,item_id) WHERE status='open';
CREATE UNIQUE INDEX trade_live_code ON player_trade_offers(city_id,code) WHERE status='open';

CREATE FUNCTION next_display_code(p_kind text,p_scope uuid) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE previous integer; candidate integer; occupied boolean;
BEGIN
 INSERT INTO short_code_cursor(kind,scope) VALUES(p_kind,p_scope) ON CONFLICT DO NOTHING;
 SELECT last_code INTO previous FROM short_code_cursor WHERE kind=p_kind AND scope=p_scope FOR UPDATE;
 FOR step IN 1..100 LOOP
   candidate := (previous+step-1)%100+1;
   IF p_kind='gig' THEN
     SELECT EXISTS(SELECT 1 FROM hustle_missions WHERE city_id=p_scope AND code=candidate AND status IN ('available','accepted','in_progress')) INTO occupied;
   ELSIF p_kind='case' THEN
     SELECT EXISTS(SELECT 1 FROM police_cases WHERE city_id=p_scope AND code=candidate AND status IN ('open','active','review')) INTO occupied;
   ELSIF p_kind='plot' THEN
     SELECT EXISTS(SELECT 1 FROM grow_plots WHERE character_id=p_scope AND code=candidate) INTO occupied;
   ELSIF p_kind='trade' THEN
     SELECT EXISTS(SELECT 1 FROM player_trade_offers WHERE city_id=p_scope AND code=candidate AND status='open') INTO occupied;
   ELSE RAISE EXCEPTION 'Unknown display code scope';
   END IF;
   IF NOT occupied THEN
     UPDATE short_code_cursor SET last_code=candidate WHERE kind=p_kind AND scope=p_scope;
     RETURN candidate;
   END IF;
 END LOOP;
 RETURN NULL;
END $$;
CREATE FUNCTION assign_display_code() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='hustle_missions' THEN
   NEW.code:=next_display_code('gig',NEW.city_id);
   IF NEW.code IS NULL THEN RETURN NULL; END IF; -- full city board
 ELSIF TG_TABLE_NAME='police_cases' THEN
   NEW.code:=next_display_code('case',NEW.city_id); -- keep evidence even when all 100 slots occupied
 ELSIF TG_TABLE_NAME='grow_plots' THEN
   NEW.code:=next_display_code('plot',NEW.character_id);
   IF NEW.code IS NULL THEN RAISE EXCEPTION 'All plot slots occupied'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER assign_gig_code BEFORE INSERT ON hustle_missions FOR EACH ROW EXECUTE FUNCTION assign_display_code();
CREATE TRIGGER assign_case_code BEFORE INSERT ON police_cases FOR EACH ROW EXECUTE FUNCTION assign_display_code();
CREATE TRIGGER assign_plot_code BEFORE INSERT ON grow_plots FOR EACH ROW EXECUTE FUNCTION assign_display_code();
CREATE FUNCTION promote_case_codes(p_city uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE item record; new_code integer;
BEGIN
 FOR item IN SELECT id FROM police_cases WHERE city_id=p_city AND code IS NULL AND status IN ('open','active','review') ORDER BY opened_at,id LOOP
   new_code:=next_display_code('case',p_city);
   EXIT WHEN new_code IS NULL;
   UPDATE police_cases SET code=new_code WHERE id=item.id;
 END LOOP;
END $$;

-- Armour raises the effective HP ceiling only while equipped and intact.
-- A proportional adjustment preserves damage and prevents re-equip healing.
CREATE FUNCTION sync_armour_health(p_character uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE new_max integer;
BEGIN
 SELECT c.base_max_health+COALESCE((SELECT sum(ceil(GREATEST(0,LEAST(100,COALESCE((i.metadata->>'healthBonus')::int,(i.metadata->>'defence')::int*3,0)))*s.condition_percent/100.0))
 FROM equipment_slots q JOIN inventory_stacks s ON s.character_id=q.character_id AND s.item_id=q.item_id
 JOIN items i ON i.id=q.item_id WHERE q.character_id=c.id AND q.slot='armour' AND s.quantity>0 AND s.condition_percent>0),0)::int
 INTO new_max FROM characters c WHERE c.id=p_character;
 IF new_max IS NOT NULL THEN
   UPDATE characters SET health=CASE WHEN health=0 THEN 0 ELSE GREATEST(1,LEAST(new_max,floor(health::numeric*new_max/max_health)::int)) END,
    max_health=new_max WHERE id=p_character AND max_health<>new_max;
 END IF;
END $$;
CREATE FUNCTION refresh_armour_health() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN PERFORM sync_armour_health(OLD.character_id); RETURN OLD; END IF;
 PERFORM sync_armour_health(NEW.character_id);
 IF TG_OP='UPDATE' AND OLD.character_id<>NEW.character_id THEN PERFORM sync_armour_health(OLD.character_id); END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER gear_hp_slots AFTER INSERT OR UPDATE OR DELETE ON equipment_slots FOR EACH ROW EXECUTE FUNCTION refresh_armour_health();
CREATE TRIGGER gear_hp_stacks AFTER INSERT OR UPDATE OF condition_percent,quantity OR DELETE ON inventory_stacks FOR EACH ROW EXECUTE FUNCTION refresh_armour_health();
SELECT sync_armour_health(id) FROM characters WHERE EXISTS(SELECT 1 FROM equipment_slots q WHERE q.character_id=characters.id);
-- One permanent Street Market location in every city with a Downtown.
INSERT INTO businesses(id,world_id,city_id,district_id,business_key,name,business_type,emoji)
SELECT gen_random_uuid(),world_id,city_id,id,'street-market','Street Market','market','🛍️'
FROM districts WHERE slug='downtown' ON CONFLICT DO NOTHING;
UPDATE game_blueprints SET payload=jsonb_set(payload,'{BUSINESSES}',(payload->'BUSINESSES')||jsonb_build_array(jsonb_build_object('key','street-market','name','Street Market','emoji','🛍️','district','downtown','sells','[]'::jsonb)))
WHERE key='default' AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(payload->'BUSINESSES') b WHERE b->>'key'='street-market');
-- Direct inventory removal by confiscation/raids also clears an obsolete listing.
CREATE FUNCTION cancel_missing_sale() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN
   UPDATE player_trade_offers SET status='cancelled' WHERE seller_id=OLD.character_id AND item_id=OLD.item_id AND status='open';
   RETURN OLD;
 END IF;
 UPDATE player_trade_offers SET status='cancelled' WHERE seller_id=NEW.character_id AND item_id=NEW.item_id AND status='open'
 AND (quantity>NEW.quantity OR condition_percent<>NEW.condition_percent OR item_metadata<>NEW.metadata);
 RETURN NEW;
END $$;
CREATE TRIGGER clear_missing_sale AFTER DELETE OR UPDATE ON inventory_stacks FOR EACH ROW EXECUTE FUNCTION cancel_missing_sale();
COMMIT;
