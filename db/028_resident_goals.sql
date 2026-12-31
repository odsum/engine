BEGIN;
-- Keep existing operator overrides on upgrade and when applying the script twice.
UPDATE worlds SET config=jsonb_build_object('npcFriendWarningChance',0.30)||config
  WHERE NOT (config ? 'npcFriendWarningChance');
UPDATE game_blueprints SET payload=jsonb_set(payload,'{DEFAULTS}',
  jsonb_build_object('npcFriendWarningChance',0.30)||COALESCE(payload->'DEFAULTS','{}'::jsonb))
  WHERE key='default';
CREATE INDEX IF NOT EXISTS jail_recent_release_idx ON jail_records(character_id,released_at DESC)
  WHERE status='released' AND court_phase<>'dismissed';
COMMIT;
