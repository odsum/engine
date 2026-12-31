BEGIN;
CREATE TEMP TABLE food_content(payload jsonb) ON COMMIT DROP;
INSERT INTO food_content VALUES ($new${"ITEMS": [{"shortcut": 60, "key": "city-compact", "name": "Civic Compact", "emoji": "🚗", "price": 900, "meta": {"vehicle": true, "security": 20, "level": 2}}, {"shortcut": 61, "key": "city-suv", "name": "Irontrail SUV", "emoji": "🚗", "price": 1800, "meta": {"vehicle": true, "security": 35, "level": 3}}, {"shortcut": 62, "key": "city-luxury", "name": "Regent Executive", "emoji": "🚗", "price": 4200, "meta": {"vehicle": true, "security": 65, "level": 5}}, {"shortcut": 63, "key": "city-sport", "name": "Vortex GT", "emoji": "🚗", "price": 6500, "meta": {"vehicle": true, "security": 85, "level": 7}}, {"shortcut": 64, "key": "heritage-revolver", "name": "Heritage Revolver", "emoji": "🛡️", "price": 360, "meta": {"slot": "weapon", "attack": 5, "firearm": true, "licence": true, "level": 4}}, {"shortcut": 65, "key": "nightfall-compact", "name": "Nightfall Compact", "emoji": "🛡️", "price": 550, "meta": {"slot": "weapon", "attack": 7, "firearm": true, "illegal": true, "level": 5}}, {"shortcut": 66, "key": "roadguard-helmet", "name": "Roadguard Helmet", "emoji": "🛡️", "price": 180, "meta": {"slot": "armour", "defence": 4, "level": 2}}, {"shortcut": 67, "key": "metro-carrier", "name": "Metro Carrier", "emoji": "🛡️", "price": 145, "meta": {"slot": "utility", "carrier": true, "level": 2}}, {"shortcut": 68, "key": "pearl-strand", "name": "Pearl Strand", "emoji": "💎", "price": 240, "meta": {"slot": "accessory", "valuable": true, "level": 2}}, {"shortcut": 69, "key": "diamond-solitaire", "name": "Diamond Solitaire", "emoji": "💎", "price": 920, "meta": {"slot": "accessory", "valuable": true, "level": 4}}, {"shortcut": 70, "key": "regent-watch", "name": "Regent Watch", "emoji": "💎", "price": 680, "meta": {"slot": "accessory", "valuable": true, "level": 3}}], "SHOPS": {"pawn": ["roadguard-helmet", "metro-carrier"], "armory": ["heritage-revolver", "roadguard-helmet"], "backroom": ["nightfall-compact"], "gilded": ["pearl-strand", "diamond-solitaire", "regent-watch"]}}$new$::jsonb);
UPDATE game_blueprints b SET payload=jsonb_set(jsonb_set(b.payload,'{ITEMS}',b.payload->'ITEMS'||(
 SELECT COALESCE(jsonb_agg(x),'[]'::jsonb) FROM food_content n,jsonb_array_elements(n.payload->'ITEMS') x
 WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(b.payload->'ITEMS') e WHERE e->>'key'=x->>'key')
)),'{BUSINESSES}',(
 SELECT jsonb_agg(CASE WHEN (n.payload->'SHOPS') ? (e->>'key') THEN jsonb_set(e,'{sells}',e->'sells'||(
 SELECT COALESCE(jsonb_agg(v),'[]'::jsonb) FROM jsonb_array_elements(n.payload->'SHOPS'->(e->>'key')) v
 WHERE NOT (e->'sells' ? (v#>>'{}'))
 )) ELSE e END ORDER BY ord)
 FROM food_content n,jsonb_array_elements(b.payload->'BUSINESSES') WITH ORDINALITY AS t(e,ord)
)) WHERE b.key='default';
DO $$
DECLARE w record; x jsonb; code integer;
BEGIN
 FOR w IN SELECT id FROM worlds LOOP
  FOR x IN SELECT i FROM food_content n,jsonb_array_elements(n.payload->'ITEMS') i LOOP
   IF EXISTS(SELECT 1 FROM items WHERE world_id=w.id AND item_key=x->>'key') THEN CONTINUE; END IF;
   SELECT n INTO code FROM generate_series(1,100) n WHERE NOT EXISTS(SELECT 1 FROM items i WHERE i.world_id=w.id AND i.shortcut=n)
    ORDER BY (n=(x->>'shortcut')::int) DESC,n LIMIT 1;
   INSERT INTO items(world_id,item_key,name,category,base_value_minor,metadata,max_stack,shortcut,emoji)
    VALUES(w.id,x->>'key',x->>'name','goods',(x->>'price')::int,x->'meta',999,code,x->>'emoji');
  END LOOP;
 END LOOP;
END $$;

INSERT INTO business_inventory(business_id,item_id,quantity,unit_price_minor)
 SELECT b.id,i.id,20,i.base_value_minor FROM businesses b JOIN items i ON i.world_id=b.world_id
 CROSS JOIN food_content n
 WHERE (n.payload->'SHOPS'->b.business_key) ? i.item_key ON CONFLICT DO NOTHING;

UPDATE worlds SET config=jsonb_build_object('gymCooldownSeconds',180,'gymCost',15,'gymSkillXp',18,'dealerTradeBonusPercent',15,'dealerTerritoryDeals',3,'crewFeudSeconds',1800,'vehicleResalePercent',65)||config;
UPDATE game_blueprints SET payload=jsonb_set(payload,'{DEFAULTS}',payload->'DEFAULTS'||jsonb_build_object('gymCooldownSeconds',180,'gymCost',15,'gymSkillXp',18,'dealerTradeBonusPercent',15,'dealerTerritoryDeals',3,'crewFeudSeconds',1800,'vehicleResalePercent',65)) WHERE key='default';
ALTER TABLE cities ADD COLUMN display_alias text CHECK (char_length(display_alias) BETWEEN 1 AND 48);
CREATE TABLE owned_vehicles (
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  deed_id uuid NOT NULL REFERENCES property_deeds(id) ON DELETE RESTRICT,
  item_id uuid NOT NULL REFERENCES items(id),
  code int NOT NULL CHECK(code BETWEEN 1 AND 100),
  PRIMARY KEY(character_id,code), UNIQUE(character_id,item_id)
);
CREATE TABLE district_territories (
 district_id uuid PRIMARY KEY REFERENCES districts(id) ON DELETE CASCADE,
 organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE
);
CREATE TABLE territory_sales (
 district_id uuid NOT NULL REFERENCES districts(id) ON DELETE CASCADE,
 organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 deals int NOT NULL DEFAULT 0, PRIMARY KEY(district_id,organization_id)
);
CREATE TABLE crew_feuds (
 organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 target_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
 district_id uuid NOT NULL REFERENCES districts(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL, next_at timestamptz NOT NULL, attempts int NOT NULL DEFAULT 0,
 PRIMARY KEY(organization_id,target_id,district_id)
);
INSERT INTO businesses(world_id,city_id,district_id,business_key,name,business_type,emoji)
 SELECT c.world_id,c.id,d.id,'dealership','Motor Row','dealership','🚗' FROM cities c
 JOIN LATERAL (SELECT id FROM districts WHERE city_id=c.id ORDER BY md5(id::text||c.id::text) LIMIT 1) d ON true
 ON CONFLICT DO NOTHING;
INSERT INTO businesses(world_id,city_id,district_id,business_key,name,business_type,emoji)
 SELECT d.world_id,d.city_id,d.id,'gym','Iron District Gym','gym','💪' FROM districts d WHERE d.slug='downtown' ON CONFLICT DO NOTHING;
INSERT INTO business_inventory(business_id,item_id,quantity,unit_price_minor)
 SELECT b.id,i.id,8,i.base_value_minor FROM businesses b JOIN items i ON i.world_id=b.world_id
 WHERE b.business_key='dealership' AND i.metadata @> '{"vehicle":true}' ON CONFLICT DO NOTHING;
COMMIT;
