BEGIN;
-- Reserve is represented by health above max_health, never permanent extra HP.
ALTER TABLE active_effects ADD COLUMN energy_started_at timestamptz,
 ADD COLUMN energy_peak integer NOT NULL DEFAULT 0 CHECK(energy_peak>=0);

CREATE FUNCTION effective_health(h integer, mh integer, peak integer, started timestamptz, ends timestamptz)
RETURNS integer LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN COALESCE(peak,0)>0 AND started IS NOT NULL THEN
   LEAST(h, mh+ceil(peak*GREATEST(0,LEAST(1,extract(epoch FROM ends-statement_timestamp())/
      GREATEST(1,extract(epoch FROM ends-started)))))::integer)
 ELSE h END
$$;

-- Armour wear/swap rescales only normal HP, never replenishes the reserve.
CREATE OR REPLACE FUNCTION sync_armour_health(p_character uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE new_max integer;
BEGIN
 SELECT c.base_max_health+COALESCE((SELECT sum(ceil(GREATEST(0,LEAST(100,COALESCE((i.metadata->>'healthBonus')::int,(i.metadata->>'defence')::int*3,0)))*s.condition_percent/100.0))
 FROM equipment_slots q JOIN inventory_stacks s ON s.character_id=q.character_id AND s.item_id=q.item_id
 JOIN items i ON i.id=q.item_id WHERE q.character_id=c.id AND q.slot='armour' AND s.quantity>0 AND s.condition_percent>0),0)::int
 INTO new_max FROM characters c WHERE c.id=p_character;
 IF new_max IS NOT NULL THEN
   UPDATE characters SET health=CASE WHEN health=0 THEN 0 ELSE
     GREATEST(1,LEAST(new_max,floor(LEAST(health,max_health)::numeric*new_max/max_health)::int))
     + LEAST(GREATEST(0,health-max_health),floor(new_max*.2)::int) END,
    max_health=new_max WHERE id=p_character AND max_health<>new_max;
 END IF;
END $$;

-- Preserve the actual unit, metadata and market reservation. Existing no-home
-- owners and legacy duplicate units are not confiscated; they can sell/pawn.
WITH moved AS (
 INSERT INTO home_vault_items(deed_id,item_id,condition_percent,metadata)
 SELECT d.id,s.item_id,s.condition_percent,s.metadata
 FROM inventory_stacks s JOIN items i ON i.id=s.item_id
 JOIN characters c ON c.id=s.character_id
 JOIN property_deeds d ON d.character_id=c.id AND d.city_id=c.city_id AND d.is_home
 WHERE i.metadata @> '{"valuable":true}'::jsonb AND s.quantity=1
 AND NOT EXISTS(SELECT 1 FROM equipment_slots q WHERE q.character_id=s.character_id AND q.item_id=s.item_id)
 ON CONFLICT DO NOTHING RETURNING deed_id,item_id
)
DELETE FROM inventory_stacks s USING moved m,property_deeds d
 WHERE d.id=m.deed_id AND s.character_id=d.character_id AND s.item_id=m.item_id;
COMMIT;
