-- The incident dashboard reads a character's existing private game events.
-- No data is copied or deleted; existing history is immediately available.
BEGIN;
CREATE INDEX IF NOT EXISTS game_events_personal_alerts_idx
 ON game_events(world_id,actor_character_id,id DESC)
 WHERE visibility='character_private';
COMMIT;
