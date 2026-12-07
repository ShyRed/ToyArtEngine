-- QA-09 database fixture: the schema as it was after migration 0007 plus representative rows
-- (M06 contract section 8.5, M12 contract section 6.1, M13 contract sections 13.6 and 14.2, M16 contract section 18.4,
-- M17 contract section 9.1). Never edit this file once a later migration exists; add after-NNNN.sql.

CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL);
INSERT INTO schema_migrations (version, name, applied_at) VALUES (1, '0001_init.sql', '2026-11-30T08:00:00.0000000Z');
INSERT INTO schema_migrations (version, name, applied_at) VALUES (2, '0002_persistence.sql', '2026-12-01T08:00:00.0000000Z');
INSERT INTO schema_migrations (version, name, applied_at) VALUES (3, '0003_critical_cache.sql', '2026-12-02T08:00:00.0000000Z');
INSERT INTO schema_migrations (version, name, applied_at) VALUES (4, '0004_open_world.sql', '2026-12-03T08:00:00.0000000Z');
INSERT INTO schema_migrations (version, name, applied_at) VALUES (5, '0005_chunk_pin_generator.sql', '2026-12-04T08:00:00.0000000Z');
INSERT INTO schema_migrations (version, name, applied_at) VALUES (6, '0006_flags.sql', '2026-12-06T08:00:00.0000000Z');
INSERT INTO schema_migrations (version, name, applied_at) VALUES (7, '0007_audit_log.sql', '2026-12-07T08:00:00.0000000Z');

CREATE TABLE accounts (
  id            TEXT PRIMARY KEY,                 -- UUIDv7, lower-case text
  username      TEXT UNIQUE,                      -- lower-case; NULL for guests
  display_name  TEXT NOT NULL,
  password_hash TEXT,                             -- "pbkdf2-sha256$<iterations>$<salt b64>$<key b64>"; NULL for guests
  roles         TEXT NOT NULL DEFAULT 'player',   -- space-separated, sorted: "admin editor player"
  created_at    TEXT NOT NULL,
  last_seen_at  TEXT NOT NULL,
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until  TEXT
);

CREATE TABLE external_logins (
  provider    TEXT NOT NULL,
  external_id TEXT NOT NULL,
  account_id  TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  PRIMARY KEY (provider, external_id)
);

CREATE TABLE sessions (                           -- one refresh-token family = one sign-in
  id         TEXT PRIMARY KEY,                    -- UUIDv7
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX sessions_account ON sessions(account_id);

CREATE TABLE refresh_tokens (
  token_hash TEXT PRIMARY KEY,                    -- SHA-256 of the token bytes, hex
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at    TEXT
);
CREATE INDEX refresh_tokens_session ON refresh_tokens(session_id);

CREATE TABLE account_settings (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  document   TEXT NOT NULL,                       -- canonical JSON of the settings document
  updated_at TEXT NOT NULL,
  PRIMARY KEY (account_id, project_id)
);

CREATE TABLE project_members (
  project_id TEXT NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  role       TEXT NOT NULL CHECK (role IN ('editor', 'viewer')),
  PRIMARY KEY (project_id, account_id)
);

CREATE TABLE assets (
  project_id TEXT NOT NULL,
  asset_id   TEXT NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('texture', 'mesh')),
  media_type TEXT NOT NULL,
  file_name  TEXT NOT NULL,
  sha256     TEXT NOT NULL,
  size       INTEGER NOT NULL,
  width      INTEGER,
  height     INTEGER,
  created_by TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (project_id, asset_id)
);
CREATE INDEX assets_sha256 ON assets(sha256);

CREATE TABLE document_revisions (
  project_id   TEXT NOT NULL,
  asset_id     TEXT NOT NULL,
  revision     INTEGER NOT NULL,                  -- 1, 2, 3 … per document
  format       TEXT NOT NULL,                     -- the envelope "type"
  content_hash TEXT NOT NULL,                     -- "sha256-<hex>" of the canonical MessagePack (§12)
  text         TEXT,                              -- canonical JSON; NULL = deleted at this revision
  author_id    TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  created_at   TEXT NOT NULL,
  PRIMARY KEY (project_id, asset_id, revision)
);

INSERT INTO accounts (id, username, display_name, password_hash, roles, created_at, last_seen_at, failed_logins, locked_until) VALUES
  ('019ad4a0-0000-7000-8000-000000000001', 'ada', 'Ada', 'pbkdf2-sha256$600000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=', 'admin editor player', '2026-11-30T08:00:00.0000000Z', '2026-11-30T09:00:00.0000000Z', 0, NULL),
  ('019ad4a0-0000-7000-8000-000000000002', 'bram', 'Bram', 'pbkdf2-sha256$600000$AQEBAQEBAQEBAQEBAQEBAQ==$AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=', 'player', '2026-11-30T08:10:00.0000000Z', '2026-11-30T08:20:00.0000000Z', 3, '2026-11-30T08:21:00.0000000Z'),
  ('019ad4a0-0000-7000-8000-000000000003', NULL, 'Guest-7K2Q', NULL, 'player', '2026-11-30T08:30:00.0000000Z', '2026-11-30T08:30:00.0000000Z', 0, NULL);

INSERT INTO external_logins (provider, external_id, account_id) VALUES
  ('example-oauth', 'ext-1', '019ad4a0-0000-7000-8000-000000000002');

INSERT INTO sessions (id, account_id, created_at, revoked_at) VALUES
  ('019ad4a0-0000-7000-8000-0000000000a1', '019ad4a0-0000-7000-8000-000000000001', '2026-11-30T09:00:00.0000000Z', NULL),
  ('019ad4a0-0000-7000-8000-0000000000a2', '019ad4a0-0000-7000-8000-000000000003', '2026-11-30T08:30:00.0000000Z', '2026-11-30T08:40:00.0000000Z');

INSERT INTO refresh_tokens (token_hash, session_id, created_at, expires_at, used_at) VALUES
  ('1111111111111111111111111111111111111111111111111111111111111111', '019ad4a0-0000-7000-8000-0000000000a1', '2026-11-30T09:00:00.0000000Z', '2026-12-30T09:00:00.0000000Z', '2026-11-30T09:10:00.0000000Z'),
  ('2222222222222222222222222222222222222222222222222222222222222222', '019ad4a0-0000-7000-8000-0000000000a1', '2026-11-30T09:10:00.0000000Z', '2026-12-30T09:10:00.0000000Z', NULL),
  ('3333333333333333333333333333333333333333333333333333333333333333', '019ad4a0-0000-7000-8000-0000000000a2', '2026-11-30T08:30:00.0000000Z', '2026-12-30T08:30:00.0000000Z', NULL);

INSERT INTO account_settings (account_id, project_id, document, updated_at) VALUES
  ('019ad4a0-0000-7000-8000-000000000001', 'sandbox', '{
  "type": "settings",
  "formatVersion": 1,
  "accessibility": {
    "reduceMotion": true
  }
}
', '2026-11-30T09:05:00.0000000Z');

INSERT INTO project_members (project_id, account_id, role) VALUES
  ('sandbox', '019ad4a0-0000-7000-8000-000000000002', 'editor');

INSERT INTO assets (project_id, asset_id, kind, media_type, file_name, sha256, size, width, height, created_by, created_at) VALUES
  ('sandbox', 'texture.wood-crate', 'texture', 'image/png', 'wood-crate.png', '4444444444444444444444444444444444444444444444444444444444444444', 2048, 64, 32, '019ad4a0-0000-7000-8000-000000000002', '2026-11-30T09:20:00.0000000Z');

INSERT INTO document_revisions (project_id, asset_id, revision, format, content_hash, text, author_id, created_at) VALUES
  ('sandbox', 'level.playroom', 1, 'level', 'sha256-5555555555555555555555555555555555555555555555555555555555555555', '{
  "type": "level",
  "formatVersion": 1,
  "id": "level.playroom"
}
', '019ad4a0-0000-7000-8000-000000000001', '2026-11-30T09:30:00.0000000Z'),
  ('sandbox', 'level.playroom', 2, 'level', 'sha256-6666666666666666666666666666666666666666666666666666666666666666', '{
  "type": "level",
  "formatVersion": 1,
  "id": "level.playroom",
  "name": "Playroom"
}
', '019ad4a0-0000-7000-8000-000000000002', '2026-11-30T09:40:00.0000000Z'),
  ('sandbox', 'data.old-notes', 1, 'data', 'sha256-7777777777777777777777777777777777777777777777777777777777777777', NULL, NULL, '2026-11-30T09:50:00.0000000Z');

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

INSERT INTO world_entities (world_id, stable_id, prefab, chunk_x, chunk_z, x, y, z, qx, qy, qz, qw, components, updated_at) VALUES
  ('level.playroom', 'crate-1', 'prefab.crate', 0, 0, 1.5, 0.25, 2.0, 0.0, 0.0, 0.0, 1.0, X'9192A677696E645570C4020102', '2026-12-01T09:00:00.0000000Z');

INSERT INTO edit_ops (world_id, chunk_x, chunk_z, seq, kind, stable_id, prefab, x, y, z, qx, qy, qz, qw, components, author_account_id, created_at) VALUES
  ('level.playroom', 0, 0, 1, 'place', 'e-aaaaaaaaaaaaaaaa', 'prefab.crate', 3.0, 0.0, 4.0, 0.0, 0.0, 0.0, 1.0, X'90', '019ad4a0-0000-7000-8000-000000000001', '2026-12-01T09:01:00.0000000Z'),
  ('level.playroom', 0, 0, 2, 'modify', 'crate-1', '', NULL, NULL, NULL, NULL, NULL, NULL, NULL, X'9192A677696E645570C4020102', NULL, '2026-12-01T09:02:00.0000000Z'),
  ('level.playroom', -1, 2, 1, 'remove', 'lamp-1', '', NULL, NULL, NULL, NULL, NULL, NULL, NULL, X'90', NULL, '2026-12-01T09:03:00.0000000Z');

INSERT INTO player_saves (account_id, world_id, level, chunk_x, chunk_z, x, y, z, qx, qy, qz, qw, inventory, data, updated_at) VALUES
  ('019ad4a0-0000-7000-8000-000000000001', 'level.playroom', 'level.playroom', -1, 0, 63.5, 0.0, 4.0, 0.0, 0.7071067811865476, 0.0, 0.7071067811865476, X'9292A66D6172626C650392A000', X'9192A57175657374C40101', '2026-12-01T09:04:00.0000000Z');

CREATE TABLE critical_data (
  world_id          TEXT    NOT NULL,
  chunk_x           INTEGER NOT NULL,
  chunk_z           INTEGER NOT NULL,
  recipe            TEXT    NOT NULL,
  step_id           TEXT    NOT NULL,
  generator         TEXT    NOT NULL,
  generator_version INTEGER NOT NULL,
  seed              INTEGER NOT NULL,              -- uint32 step seed
  input_hash        TEXT    NOT NULL,
  data_tag          INTEGER NOT NULL,
  payload           BLOB    NOT NULL,
  payload_hash      TEXT    NOT NULL,
  created_at        TEXT    NOT NULL,
  PRIMARY KEY (world_id, chunk_x, chunk_z, recipe, step_id)
);
CREATE INDEX critical_data_generator ON critical_data (generator, generator_version);

INSERT INTO critical_data (world_id, chunk_x, chunk_z, recipe, step_id, generator, generator_version, seed, input_hash, data_tag, payload, payload_hash, created_at) VALUES
  ('level.yard', 0, 0, 'yard.sample', 'terrain', 'terrain', 1, 4294967295, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 200, X'93010203', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', '2026-12-02T09:00:00.0000000Z'),
  ('', -1, 3, 'yard.sample', 'layout', 'layout', 1, 42, 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc', 201, X'90', 'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd', '2026-12-02T09:01:00.0000000Z');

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
  generator_version INTEGER NOT NULL, generator TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (world_id, chunk_x, chunk_z, step_id)
);
CREATE TABLE world_flags (
  world_id   TEXT NOT NULL,
  name       TEXT NOT NULL,
  value      INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (world_id, name)
);
CREATE INDEX world_entities_chunk ON world_entities (world_id, chunk_x, chunk_z);

INSERT INTO edit_ops (world_id, chunk_x, chunk_z, seq, kind, stable_id, prefab, x, y, z, qx, qy, qz, qw, components, author_account_id, created_at) VALUES
  ('level.open-world', 2, -1, 3, 'kitPiece', '', '', NULL, NULL, NULL, NULL, NULL, NULL, NULL, X'9192A9246B69745069656365C41B99A96B69742E6865646765CD03E8CD03E8020003A46175746F01C2', NULL, '2026-12-03T09:00:00.0000000Z');

INSERT INTO edit_chunks (world_id, chunk_x, chunk_z, last_seq, compacted_through, op_count, revision, updated_at) VALUES
  ('level.open-world', 2, -1, 3, 2, 1, 2, '2026-12-03T09:00:00.0000000Z');

INSERT INTO world_generator_pins (world_id, step_id, generator, generator_version, created_at) VALUES
  ('level.open-world', 'terrain', 'terrain', 1, '2026-12-03T08:30:00.0000000Z');

INSERT INTO chunk_generator_pins (world_id, chunk_x, chunk_z, step_id, generator_version, generator) VALUES
  ('level.open-world', 2, -1, 'terrain', 2, 'terrain');

INSERT INTO world_flags (world_id, name, value, updated_at) VALUES
  ('level.yard', 'bridge.built', 1, '2026-12-06T10:00:00.0000000Z');

CREATE TABLE audit_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  at         TEXT NOT NULL,              -- ISO 8601 UTC ("O")
  actor_id   TEXT,                       -- account id; NULL for system and API keys
  actor_name TEXT NOT NULL,              -- username or display name, "system", or "key:<name>"
  action     TEXT NOT NULL,              -- M17 contract section 9.2
  target     TEXT NOT NULL DEFAULT '',   -- account id, asset id, room id, backup name, ...
  details    TEXT NOT NULL DEFAULT '{}', -- canonical JSON object
  ip         TEXT                        -- remote IP after forwarded headers; NULL for system
);
CREATE INDEX audit_log_at ON audit_log(at);
CREATE INDEX audit_log_action ON audit_log(action, id);

INSERT INTO audit_log (at, actor_id, actor_name, action, target, details, ip) VALUES
  ('2026-12-07T09:00:00.0000000Z', NULL, 'system', 'account.roles.bootstrap', '019ad4a0-0000-7000-8000-000000000001', '{"roles":["admin","editor","player"]}', NULL),
  ('2026-12-07T09:05:00.0000000Z', '019ad4a0-0000-7000-8000-000000000001', 'ada', 'account.roles.set', '019ad4a0-0000-7000-8000-000000000002', '{"previous":["player"],"roles":["editor","player"]}', '127.0.0.1'),
  ('2026-12-07T09:10:00.0000000Z', NULL, 'key:metrics', 'backup.create', '20261207T091000Z', '{}', '127.0.0.1');
