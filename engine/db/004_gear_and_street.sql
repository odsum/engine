BEGIN;
CREATE TABLE equipment_slots (
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  slot text NOT NULL CHECK (slot IN ('weapon','armour')),
  item_id uuid NOT NULL REFERENCES items(id),
  PRIMARY KEY (character_id, slot)
);
CREATE TABLE licences (
  character_id uuid PRIMARY KEY REFERENCES characters(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('active','revoked')),
  issued_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
CREATE TABLE active_effects (
  character_id uuid PRIMARY KEY REFERENCES characters(id) ON DELETE CASCADE,
  item_key text NOT NULL,
  ends_at timestamptz NOT NULL,
  blocked_until timestamptz NOT NULL,
  drawback_applied boolean NOT NULL DEFAULT false
);
CREATE TABLE market_prices (
  district_id uuid NOT NULL REFERENCES districts(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  price bigint NOT NULL CHECK (price > 0),
  demand_left integer NOT NULL CHECK (demand_left >= 0),
  demand_reset_at timestamptz NOT NULL,
  PRIMARY KEY (district_id, item_id)
);
CREATE TABLE stashes (
  character_id uuid NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES items(id),
  quantity integer NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (character_id, item_id)
);
-- Bats bought before weapon slots existed stay equipped.
UPDATE items SET metadata='{"slot":"weapon","attack":6}', max_stack=1 WHERE item_key='bat';
UPDATE inventory_stacks s SET quantity=1 FROM items i WHERE i.id=s.item_id AND i.item_key='bat';
INSERT INTO equipment_slots SELECT s.character_id, 'weapon', s.item_id FROM inventory_stacks s
  JOIN items i ON i.id=s.item_id WHERE i.item_key='bat';
COMMIT;
