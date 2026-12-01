-- 0002_persistence: Game World persistence, Edit Layers and Player saves (M10 contract section 10.2, ADR 0075).
-- Shipped migrations are never edited; MigrationHashes pins this file (M06 contract section 8.2).

CREATE TABLE world_entities (
  world_id   TEXT NOT NULL,
  stable_id  TEXT NOT NULL,
  prefab     TEXT NOT NULL,
  chunk_x    INTEGER NOT NULL, chunk_z INTEGER NOT NULL,
  x REAL NOT NULL, y REAL NOT NULL, z REAL NOT NULL,          -- Chunk-local x, z; absolute y (metres)
  qx REAL NOT NULL, qy REAL NOT NULL, qz REAL NOT NULL, qw REAL NOT NULL,
  components BLOB NOT NULL,                                    -- MessagePack array of [name, bytes]
  updated_at TEXT NOT NULL,
  PRIMARY KEY (world_id, stable_id)
);
CREATE TABLE edit_ops (
  world_id   TEXT NOT NULL,
  chunk_x    INTEGER NOT NULL, chunk_z INTEGER NOT NULL,
  seq        INTEGER NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('place','remove','modify','terrain','kitPiece')),
  stable_id  TEXT NOT NULL,
  prefab     TEXT NOT NULL DEFAULT '',
  x REAL, y REAL, z REAL, qx REAL, qy REAL, qz REAL, qw REAL,
  components BLOB NOT NULL,                                    -- MessagePack array of [name, bytes]
  author_account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (world_id, chunk_x, chunk_z, seq)
);
CREATE TABLE player_saves (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  world_id   TEXT NOT NULL,
  level      TEXT NOT NULL,
  chunk_x    INTEGER NOT NULL, chunk_z INTEGER NOT NULL,
  x REAL NOT NULL, y REAL NOT NULL, z REAL NOT NULL,
  qx REAL NOT NULL, qy REAL NOT NULL, qz REAL NOT NULL, qw REAL NOT NULL,
  inventory  BLOB NOT NULL,                                    -- MessagePack array of [itemId, count]
  data       BLOB NOT NULL,                                    -- MessagePack array of [key, bytes]
  updated_at TEXT NOT NULL,
  PRIMARY KEY (account_id, world_id)
);
