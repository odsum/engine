BEGIN;
UPDATE worlds SET config=jsonb_build_object('policeCaseSeconds',300,'policeBankCaseSeconds',900,'policeRepeatCaseSeconds',900,'policeRepeatWindowSeconds',1800,'policeStationDistrict','downtown')||config;
UPDATE game_blueprints SET payload=jsonb_set(payload,'{DEFAULTS}',jsonb_build_object('policeCaseSeconds',300,'policeBankCaseSeconds',900,'policeRepeatCaseSeconds',900,'policeRepeatWindowSeconds',1800,'policeStationDistrict','downtown')||(payload->'DEFAULTS')) WHERE key='default';

-- Persistent business protection and bounded crew retaliation.
CREATE TABLE IF NOT EXISTS business_protection (
  business_id uuid PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  boss_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS npc_business_feuds (
  boss_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  target_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  raids integer NOT NULL DEFAULT 1 CHECK(raids>0),
  attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
  next_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY(boss_id,target_id)
);
CREATE INDEX IF NOT EXISTS npc_business_feuds_due ON npc_business_feuds(next_at,expires_at);

-- Cosmetic valuables are available to every character.
CREATE TEMP TABLE fashion_content(payload jsonb) ON COMMIT DROP;
INSERT INTO fashion_content VALUES ($fashion$
{
 "ITEMS":[
 {"shortcut":40,"key":"pearl-necklace","name":"Pearl Necklace","emoji":"📿","price":180,"meta":{"slot":"accessory","valuable":true,"rarity":"rare"}},
 {"shortcut":41,"key":"gemstone-earrings","name":"Gemstone Earrings","emoji":"💎","price":275,"meta":{"slot":"accessory","valuable":true,"rarity":"rare"}},
 {"shortcut":42,"key":"silk-clutch","name":"Silk Clutch","emoji":"👝","price":220,"meta":{"slot":"utility","valuable":true,"rarity":"rare"}},
 {"shortcut":43,"key":"boutique-sunglasses","name":"Boutique Sunglasses","emoji":"🕶️","price":95,"meta":{"slot":"accessory","valuable":true,"rarity":"common"}}
 ],
 "SHOPS":{"gilded":["pearl-necklace","gemstone-earrings","silk-clutch","boutique-sunglasses"]}
}
$fashion$::jsonb);
UPDATE game_blueprints b SET payload=jsonb_set(
 jsonb_set(b.payload,'{ITEMS}',b.payload->'ITEMS'||(
 SELECT COALESCE(jsonb_agg(x),'[]'::jsonb) FROM fashion_content n,jsonb_array_elements(n.payload->'ITEMS') x
 WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(b.payload->'ITEMS') e WHERE e->>'key'=x->>'key')
 )),
 '{BUSINESSES}',(SELECT jsonb_agg(CASE WHEN x->>'key'='gilded' THEN jsonb_set(x,'{sells}',(SELECT jsonb_agg(DISTINCT k) FROM jsonb_array_elements(x->'sells'||(SELECT payload->'SHOPS'->'gilded' FROM fashion_content)) k)) ELSE x END ORDER BY ord)
 FROM jsonb_array_elements(b.payload->'BUSINESSES') WITH ORDINALITY a(x,ord)))
 WHERE b.key='default';
DO $$
DECLARE w record; x jsonb; code integer;
BEGIN
 FOR w IN SELECT id FROM worlds LOOP
  FOR x IN SELECT i FROM fashion_content n,jsonb_array_elements(n.payload->'ITEMS') i LOOP
   IF EXISTS(SELECT 1 FROM items WHERE world_id=w.id AND item_key=x->>'key') THEN CONTINUE; END IF;
   SELECT n INTO code FROM generate_series(1,100) n WHERE NOT EXISTS(SELECT 1 FROM items i WHERE i.world_id=w.id AND i.shortcut=n)
     ORDER BY (n=(x->>'shortcut')::int) DESC,n LIMIT 1;
   -- A fully customized 100-code catalogue can still sell the item by name.
   INSERT INTO items(world_id,item_key,name,category,base_value_minor,metadata,max_stack,shortcut,emoji)
    VALUES(w.id,x->>'key',x->>'name','goods',(x->>'price')::int,x->'meta',1,code,x->>'emoji');
  END LOOP;
 END LOOP;
END $$;
INSERT INTO business_inventory(business_id,item_id,quantity,unit_price_minor)
 SELECT b.id,i.id,20,i.base_value_minor FROM businesses b JOIN items i ON i.world_id=b.world_id
 JOIN fashion_content n ON true JOIN LATERAL jsonb_array_elements(n.payload->'ITEMS') x ON x->>'key'=i.item_key
 WHERE b.business_key='gilded' ON CONFLICT DO NOTHING;
COMMIT;
