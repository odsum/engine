BEGIN;
-- One capital allowance per NPC; durable rotation progress across restarts.
CREATE TABLE IF NOT EXISTS npc_economy_state (
 character_id uuid PRIMARY KEY REFERENCES characters(id) ON DELETE CASCADE,
 last_action_at timestamptz,
 last_action text NOT NULL DEFAULT 'Starting out'
);
UPDATE worlds SET config=jsonb_build_object(
 'npcEconomyEnabled',true,'npcKingpinCapital',4500,'npcBossCapital',1800,'npcPoliceCapital',350,
 'npcWalletReserve',100,'npcMaxProperties',3,'npcSavingsCap',5000
)||config;
UPDATE game_blueprints SET payload=jsonb_set(payload,'{DEFAULTS}',jsonb_build_object(
 'npcEconomyEnabled',true,'npcKingpinCapital',4500,'npcBossCapital',1800,'npcPoliceCapital',350,
 'npcWalletReserve',100,'npcMaxProperties',3,'npcSavingsCap',5000
)||(payload->'DEFAULTS')) WHERE key='default';
COMMIT;
