-- 0001_init: the M06 schema (accounts, sessions, settings, members, assets, document revisions).
-- Shipped migrations are never edited; MigrationHashes pins this file (M06 contract section 8.2).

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
