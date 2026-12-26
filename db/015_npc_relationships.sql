BEGIN;
-- Directed NPC memory: stable character IDs survive renames and travel.
CREATE TABLE IF NOT EXISTS npc_relationships (
  npc_character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  other_character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  affinity integer NOT NULL DEFAULT 0 CHECK (affinity BETWEEN -100 AND 100),
  encounters integer NOT NULL DEFAULT 0 CHECK (encounters >= 0),
  hostile_encounters integer NOT NULL DEFAULT 0 CHECK (hostile_encounters >= 0),
  last_interaction text NOT NULL,
  last_interaction_at timestamptz NOT NULL DEFAULT now(),
  last_talk_at timestamptz,
  PRIMARY KEY(npc_character_id,other_character_id),
  CHECK(npc_character_id<>other_character_id)
);
CREATE INDEX IF NOT EXISTS npc_relationships_other_idx ON npc_relationships(other_character_id);
-- Preserve administrator overrides and update the starter blueprint for new worlds.
UPDATE worlds SET config=jsonb_build_object('npcTalkCooldownSeconds',300)||config;
UPDATE game_blueprints SET payload=jsonb_set(payload,'{DEFAULTS}',jsonb_build_object('npcTalkCooldownSeconds',300)||(payload->'DEFAULTS')) WHERE key='default';
COMMIT;
