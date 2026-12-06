-- 0006_flags: world-scope Flags of Game Worlds (M16 contract section 18.4, ADR 0104).
-- Player Flags live in the Player save's data under flag.<name>; this table holds the Game World's.
-- Shipped migrations are never edited; MigrationHashes pins this file (M06 contract section 8.2).

CREATE TABLE world_flags (
  world_id   TEXT NOT NULL,
  name       TEXT NOT NULL,
  value      INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (world_id, name)
);
