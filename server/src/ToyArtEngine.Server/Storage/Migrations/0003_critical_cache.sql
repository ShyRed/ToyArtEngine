-- 0003_critical_cache: the Critical Data cache, one row per (world, Chunk, Recipe, step) (M12 contract section 6.1, ADR 0083).
-- Shipped migrations are never edited; MigrationHashes pins this file (M06 contract section 8.2).

CREATE TABLE critical_data (
  world_id          TEXT    NOT NULL,
  chunk_x           INTEGER NOT NULL,
  chunk_z           INTEGER NOT NULL,
  recipe            TEXT    NOT NULL,
  step_id           TEXT    NOT NULL,
  generator         TEXT    NOT NULL,
  generator_version INTEGER NOT NULL,
  seed              INTEGER NOT NULL,              -- uint32 step seed
  input_hash        TEXT    NOT NULL,              -- M12 contract section 6.2
  data_tag          INTEGER NOT NULL,
  payload           BLOB    NOT NULL,
  payload_hash      TEXT    NOT NULL,
  created_at        TEXT    NOT NULL,
  PRIMARY KEY (world_id, chunk_x, chunk_z, recipe, step_id)
);
CREATE INDEX critical_data_generator ON critical_data (generator, generator_version);
