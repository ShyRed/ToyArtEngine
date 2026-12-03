-- 0005_chunk_pin_generator: the Critical Generator a Chunk pin was written for (M13 contract section 14.2, ADR 0090).
-- A Chunk pin applies only while its step still names that Generator; '' marks pins written before this migration.
-- Shipped migrations are never edited; MigrationHashes pins this file (M06 contract section 8.2).

ALTER TABLE chunk_generator_pins ADD COLUMN generator TEXT NOT NULL DEFAULT '';
