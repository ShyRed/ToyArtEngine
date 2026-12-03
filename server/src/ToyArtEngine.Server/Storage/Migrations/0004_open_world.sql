-- 0004_open_world: per-Chunk Edit Layer state and Generator Version pins of Open Worlds (M13 contract sections 13.6 and 14.2, ADR 0089, ADR 0090).
-- Shipped migrations are never edited; MigrationHashes pins this file (M06 contract section 8.2).

CREATE TABLE edit_chunks (
  world_id          TEXT NOT NULL,
  chunk_x           INTEGER NOT NULL, chunk_z INTEGER NOT NULL,
  last_seq          INTEGER NOT NULL,
  compacted_through INTEGER NOT NULL DEFAULT 0,
  op_count          INTEGER NOT NULL,
  revision          INTEGER NOT NULL DEFAULT 1,
  updated_at        TEXT NOT NULL,
  PRIMARY KEY (world_id, chunk_x, chunk_z)
);
CREATE TABLE world_generator_pins (
  world_id TEXT NOT NULL, step_id TEXT NOT NULL,
  generator TEXT NOT NULL, generator_version INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (world_id, step_id)
);
CREATE TABLE chunk_generator_pins (
  world_id TEXT NOT NULL, chunk_x INTEGER NOT NULL, chunk_z INTEGER NOT NULL, step_id TEXT NOT NULL,
  generator_version INTEGER NOT NULL,
  PRIMARY KEY (world_id, chunk_x, chunk_z, step_id)
);
CREATE INDEX world_entities_chunk ON world_entities (world_id, chunk_x, chunk_z);
