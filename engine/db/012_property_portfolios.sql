BEGIN;
CREATE TABLE IF NOT EXISTS property_deeds (
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  city_id uuid NOT NULL REFERENCES cities(id) ON DELETE CASCADE,
  property_key text NOT NULL,
  purchase_minor integer NOT NULL CHECK(purchase_minor>0),
  rent_minor integer NOT NULL CHECK(rent_minor>0),
  acquired_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  rent_cursor timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(character_id,city_id,property_key)
);
COMMIT;
