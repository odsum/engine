-- Chat rooms and players for the HTTP server. One shared world; each registered room is a city in it.
CREATE TABLE rooms (
  provider text NOT NULL,
  room text NOT NULL,
  city_id uuid NOT NULL UNIQUE REFERENCES cities(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, room)
);
-- A player name belongs to the first client that claims it. Delete the row to let its owner claim it again.
CREATE TABLE player_tokens (
  provider text NOT NULL,
  username text NOT NULL,
  token_hash text NOT NULL UNIQUE, -- sha256; the token itself is never stored
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, username)
);
