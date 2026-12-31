-- Same release (0.17.40): configurable per-property storage, preserving
-- existing contents and any server-specific capacity override.
BEGIN;
UPDATE worlds SET config=jsonb_build_object('propertyVaultSlots',12)||config;
UPDATE game_blueprints SET payload=jsonb_set(payload,'{DEFAULTS}',jsonb_build_object('propertyVaultSlots',12)||(payload->'DEFAULTS')) WHERE key='default';
COMMIT;
