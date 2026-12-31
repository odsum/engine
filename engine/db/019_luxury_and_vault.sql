BEGIN;
-- New catalogue entries; never replace custom live content.
CREATE TEMP TABLE luxury_content(payload jsonb) ON COMMIT DROP;
INSERT INTO luxury_content VALUES ($luxury$
{
  "ITEMS": [
    {
      "shortcut": 30,
      "key": "steel-watch",
      "name": "Steel Watch",
      "emoji": "⌚",
      "price": 65,
      "meta": {
        "slot": "accessory",
        "valuable": true,
        "rarity": "common"
      }
    },
    {
      "shortcut": 31,
      "key": "gold-watch",
      "name": "Gold Watch",
      "emoji": "⌚",
      "price": 380,
      "meta": {
        "slot": "accessory",
        "valuable": true,
        "rarity": "rare"
      }
    },
    {
      "shortcut": 32,
      "key": "gold-chain",
      "name": "Gold Chain",
      "emoji": "📿",
      "price": 240,
      "meta": {
        "slot": "accessory",
        "valuable": true,
        "rarity": "rare"
      }
    },
    {
      "shortcut": 33,
      "key": "signet-ring",
      "name": "Signet Ring",
      "emoji": "💍",
      "price": 125,
      "meta": {
        "slot": "accessory",
        "valuable": true,
        "rarity": "common"
      }
    },
    {
      "shortcut": 34,
      "key": "leather-purse",
      "name": "Leather Purse",
      "emoji": "👛",
      "price": 90,
      "meta": {
        "slot": "utility",
        "valuable": true,
        "rarity": "common"
      }
    },
    {
      "shortcut": 35,
      "key": "designer-handbag",
      "name": "Designer Handbag",
      "emoji": "👜",
      "price": 520,
      "meta": {
        "slot": "utility",
        "valuable": true,
        "rarity": "epic"
      }
    }
  ],
  "BUSINESSES": [
    {
      "key": "gilded",
      "name": "Gilded Luxury",
      "emoji": "💎",
      "district": "downtown",
      "sells": [
        "steel-watch",
        "gold-watch",
        "gold-chain",
        "signet-ring",
        "leather-purse",
        "designer-handbag"
      ]
    }
  ]
}
$luxury$::jsonb);
UPDATE game_blueprints b SET payload=jsonb_set(jsonb_set(b.payload,'{ITEMS}',b.payload->'ITEMS'||(
 SELECT COALESCE(jsonb_agg(x),'[]'::jsonb) FROM luxury_content n,jsonb_array_elements(n.payload->'ITEMS') x
 WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(b.payload->'ITEMS') e WHERE e->>'key'=x->>'key')
)),'{BUSINESSES}',b.payload->'BUSINESSES'||(
 SELECT COALESCE(jsonb_agg(x),'[]'::jsonb) FROM luxury_content n,jsonb_array_elements(n.payload->'BUSINESSES') x
 WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(b.payload->'BUSINESSES') e WHERE e->>'key'=x->>'key')
)) WHERE b.key='default';

DO $$
DECLARE w record; x jsonb; code integer;
BEGIN
 FOR w IN SELECT id FROM worlds LOOP
  FOR x IN SELECT i FROM luxury_content n,jsonb_array_elements(n.payload->'ITEMS') i LOOP
   IF EXISTS(SELECT 1 FROM items WHERE world_id=w.id AND item_key=x->>'key') THEN CONTINUE; END IF;
   SELECT n INTO code FROM generate_series(1,100) n WHERE NOT EXISTS(SELECT 1 FROM items i WHERE i.world_id=w.id AND i.shortcut=n)
    ORDER BY (n=(x->>'shortcut')::int) DESC,n LIMIT 1;
   INSERT INTO items(world_id,item_key,name,category,base_value_minor,metadata,max_stack,shortcut,emoji)
    VALUES(w.id,x->>'key',x->>'name','goods',(x->>'price')::int,x->'meta',1,code,x->>'emoji');
  END LOOP;
 END LOOP;
END $$;
INSERT INTO businesses(world_id,city_id,district_id,business_key,name,business_type,emoji)
 SELECT d.world_id,d.city_id,d.id,'gilded','Gilded Luxury','gilded','💎'
 FROM districts d WHERE d.slug='downtown' ON CONFLICT DO NOTHING;
INSERT INTO business_inventory(business_id,item_id,quantity,unit_price_minor)
 SELECT b.id,i.id,20,i.base_value_minor FROM businesses b JOIN items i ON i.world_id=b.world_id
 JOIN luxury_content n ON true JOIN LATERAL jsonb_array_elements(n.payload->'ITEMS') x ON x->>'key'=i.item_key
 WHERE b.business_key='gilded' ON CONFLICT DO NOTHING;

-- One actual unit per type per deed, with original condition and upgrade data.
-- Vault contents are NOT inventory, equipped gear or market stock.
CREATE TABLE home_vault_items (
 deed_id uuid NOT NULL REFERENCES property_deeds(id) ON DELETE RESTRICT,
 item_id uuid NOT NULL REFERENCES items(id),
 condition_percent integer NOT NULL CHECK(condition_percent BETWEEN 0 AND 100),
 metadata jsonb NOT NULL DEFAULT '{}',
 PRIMARY KEY(deed_id,item_id)
);
ALTER TABLE property_definitions ADD COLUMN vault_difficulty integer NOT NULL DEFAULT 40 CHECK(vault_difficulty BETWEEN 0 AND 100);
UPDATE property_definitions SET vault_difficulty=LEAST(80,25+min_level*5);
ALTER TABLE home_incidents ADD COLUMN lost_item_name text, ADD COLUMN vault_opened boolean;
-- Used goods are real inventory lots, not restocked new goods. Pawn and
-- private offers share one live 1–100 display-code space.
CREATE TABLE pawn_stock (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 city_id uuid NOT NULL REFERENCES cities(id),
 pawn_business_id uuid NOT NULL REFERENCES businesses(id),
 item_id uuid NOT NULL REFERENCES items(id),
 code integer NOT NULL CHECK(code BETWEEN 1 AND 100),
 quantity integer NOT NULL CHECK(quantity>=0),
 price_minor bigint NOT NULL CHECK(price_minor>0),
 condition_percent integer NOT NULL CHECK(condition_percent BETWEEN 0 AND 100),
 item_metadata jsonb NOT NULL DEFAULT '{}',
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX pawn_live_code ON pawn_stock(city_id,code) WHERE quantity>0;
CREATE OR REPLACE FUNCTION next_display_code(p_kind text,p_scope uuid) RETURNS integer LANGUAGE plpgsql AS $$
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
     SELECT EXISTS(SELECT 1 FROM player_trade_offers WHERE city_id=p_scope AND code=candidate AND status='open') OR EXISTS(SELECT 1 FROM pawn_stock WHERE city_id=p_scope AND code=candidate AND quantity>0) INTO occupied;
   ELSE RAISE EXCEPTION 'Unknown display code scope';
   END IF;
   IF NOT occupied THEN
     UPDATE short_code_cursor SET last_code=candidate WHERE kind=p_kind AND scope=p_scope;
     RETURN candidate;
   END IF;
 END LOOP;
 RETURN NULL;
END $$;
COMMIT;
