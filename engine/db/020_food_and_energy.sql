BEGIN;
CREATE TEMP TABLE food_content(payload jsonb) ON COMMIT DROP;
INSERT INTO food_content VALUES ($food$
{
  "ITEMS": [
    {
      "shortcut": 36,
      "key": "rush-energy",
      "name": "Rush Energy",
      "emoji": "⚡",
      "price": 12,
      "meta": {
        "energyDrink": true,
        "heal": 12,
        "crash": 5,
        "boostSeconds": 90
      }
    },
    {
      "shortcut": 37,
      "key": "street-burger",
      "name": "Street Burger",
      "emoji": "🍔",
      "price": 22,
      "meta": {
        "heal": 20
      }
    },
    {
      "shortcut": 38,
      "key": "orchard-apples",
      "name": "Orchard Apples",
      "emoji": "🍎",
      "price": 8,
      "meta": {
        "heal": 7
      }
    },
    {
      "shortcut": 39,
      "key": "chicken-sandwich",
      "name": "Chicken Sandwich",
      "emoji": "🥪",
      "price": 15,
      "meta": {
        "heal": 14
      }
    }
  ],
  "SHOPS": {
    "diner": [
      "rush-energy",
      "street-burger",
      "chicken-sandwich"
    ],
    "grocery": [
      "rush-energy",
      "orchard-apples",
      "chicken-sandwich"
    ]
  }
}
$food$::jsonb);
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
ALTER TABLE active_effects ADD COLUMN health_crash integer NOT NULL DEFAULT 0 CHECK(health_crash>=0);
COMMIT;
