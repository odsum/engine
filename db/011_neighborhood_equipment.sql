BEGIN;
ALTER TABLE equipment_slots DROP CONSTRAINT IF EXISTS equipment_slots_slot_check;
ALTER TABLE equipment_slots ADD CONSTRAINT equipment_slots_slot_check CHECK (slot IN ('weapon','armour','accessory','utility'));
WITH catalog(item_key,name,price,metadata,stockist) AS (VALUES
 ('deli-wrap','Corner Deli Wrap',12,'{"heal":12,"rarity":"everyday"}'::jsonb,'grocery'),
 ('clinic-wrap','Clinic Dressing',25,'{"heal":30,"rarity":"everyday"}'::jsonb,'grocery'),
 ('blockguard-coat','Blockguard Coat',280,'{"slot":"armour","defence":4,"level":3,"rarity":"specialist","kit":"blockguard"}'::jsonb,'armory'),
 ('blockguard-wraps','Blockguard Wrist Wraps',95,'{"slot":"accessory","attack":1,"level":2,"rarity":"specialist","kit":"blockguard"}'::jsonb,'armory'),
 ('shiftline-bag','Shiftline Messenger Bag',100,'{"slot":"utility","level":1,"rarity":"everyday","kit":"shiftline"}'::jsonb,'hardware'),
 ('shiftline-boots','Shiftline Work Boots',120,'{"slot":"accessory","defence":1,"level":1,"rarity":"everyday","kit":"shiftline"}'::jsonb,'hardware')
), hashed AS (
 SELECT w.id AS world_id,c.*,encode(digest(w.id::text||'|item|'||c.item_key,'sha256'),'hex') AS h FROM worlds w CROSS JOIN catalog c
)
INSERT INTO items(id,world_id,item_key,name,category,base_value_minor,max_stack,metadata)
SELECT (substr(h,1,8)||'-'||substr(h,9,4)||'-4'||substr(h,14,3)||'-8'||substr(h,18,3)||'-'||substr(h,21,12))::uuid,
 world_id,item_key,name,'goods',price,CASE WHEN metadata ? 'slot' THEN 1 ELSE 999 END,metadata FROM hashed ON CONFLICT DO NOTHING;
INSERT INTO business_inventory(business_id,item_id,quantity,unit_price_minor)
SELECT b.id,i.id,20,i.base_value_minor FROM businesses b JOIN items i ON b.world_id=i.world_id
WHERE (b.business_key='grocery' AND i.item_key IN ('deli-wrap','clinic-wrap'))
   OR (b.business_key='armory' AND i.item_key IN ('blockguard-coat','blockguard-wraps'))
   OR (b.business_key='hardware' AND i.item_key IN ('shiftline-bag','shiftline-boots'))
ON CONFLICT DO NOTHING;
COMMIT;
