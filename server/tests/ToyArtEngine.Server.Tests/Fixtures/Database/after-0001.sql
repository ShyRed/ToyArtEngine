-- QA-09 database fixture: the schema as it was after migration 0001 plus representative rows
-- (M06 contract section 8.5). Never edit this file once a later migration exists; add after-NNNN.sql.

CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL);
INSERT INTO schema_migrations (version, name, applied_at) VALUES (1, '0001_init.sql', '2026-11-30T08:00:00.0000000Z');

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
