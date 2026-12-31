-- 0.17.40 final: individual vault sizes, never delete existing contents.
BEGIN;
ALTER TABLE property_definitions ADD COLUMN IF NOT EXISTS vault_slots integer NOT NULL DEFAULT 4 CHECK(vault_slots BETWEEN 1 AND 100);
UPDATE property_definitions SET vault_slots=CASE property_key
 WHEN 'dock-lockup' THEN 3 WHEN 'market-loft' THEN 4 WHEN 'foundry-workshop' THEN 6 WHEN 'downtown-suite' THEN 8 ELSE vault_slots END;
UPDATE game_blueprints SET payload=jsonb_set(payload,'{PROPERTIES}',(
 SELECT jsonb_agg(p || jsonb_build_object('vaultSlots',CASE p->>'key' WHEN 'dock-lockup' THEN 3 WHEN 'market-loft' THEN 4 WHEN 'foundry-workshop' THEN 6 WHEN 'downtown-suite' THEN 8 ELSE COALESCE((p->>'vaultSlots')::int,4) END) ORDER BY ord)
 FROM jsonb_array_elements(payload->'PROPERTIES') WITH ORDINALITY AS a(p,ord)
)) WHERE key='default' AND jsonb_typeof(payload->'PROPERTIES')='array' AND jsonb_array_length(payload->'PROPERTIES')>0;
UPDATE worlds SET config=jsonb_build_object('bagExposureSeconds',1800)||config;
UPDATE game_blueprints SET payload=jsonb_set(payload,'{DEFAULTS}',jsonb_build_object('bagExposureSeconds',1800)||(payload->'DEFAULTS')) WHERE key='default';
COMMIT;
