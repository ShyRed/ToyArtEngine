-- 0007_audit_log: the audit log of admin actions and saves (M17 contract section 9.1, SEC-16).
-- Never holds a secret: no Admin API Key, signing key or password is written here.
-- Shipped migrations are never edited; MigrationHashes pins this file (M06 contract section 8.2).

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
