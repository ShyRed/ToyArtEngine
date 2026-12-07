# 0113. Backups are database snapshots plus shared blob copies; restore only into a fresh server

- Status: Accepted
- Date: 2026-12-07

## Context

SRV-24 asks for scheduled online SQLite backups (every 6 h, keep 7) and guidance for the asset
store. The M17 exit criterion asks that a backup restores into a fresh server with identical
Accounts, Projects and Game World state. Accounts, Project revisions, Edit Layers, Flags and saves
live in SQLite. Uploaded Asset bytes live in `DataRoot/blobs/` as immutable files named by their
SHA-256 (M06 §11).

## Decision

- **A backup is a folder** `<Backups:Directory>/<UTC timestamp>/`. It contains:
  - `toyart.db`, written by `VACUUM INTO` (consistent, online and compacted);
  - `backup.json`, a manifest with the format version, the engine version, the schema version,
    the time and the SHA-256 of every blob present at that moment.
- **Blobs are copied into one shared, content-addressed `blobs/` folder** next to the backups.
  Only missing blobs are copied, so a backup costs the database plus new uploads. Pruning keeps
  the newest `Keep` backups and deletes blobs that no kept manifest names.
- **The scheduler** runs every `Interval` (6 h) on the injected `TimeProvider`. It is on by
  default outside Development. An admin can also start a backup (`POST /api/admin/backups`). One
  backup runs at a time.
- **A backup holds what is committed.** Game World state that a Room has not flushed yet is not
  in it; that is at most the 10 s flush interval of M10.
- **Restore is a startup option, never an online operation.** Set `ToyArt:Backups:RestoreFrom`
  on a server without a database file. The server copies the snapshot, then verifies and copies
  the blobs, before migrations run. If a database file exists, it refuses to overwrite it and
  logs TAE8518.

## Consequences

Positive:

- Backups are plain files, so operators can copy them off the machine with any tool.
- Restoring works the same in a container, on a VPS and in a test.

Negative:

- Backups on the same disk do not survive losing that disk. The guide requires an off-machine
  copy.
- Restoring over an existing database takes a manual step: move the old file away first. That
  step is deliberate.

## Alternatives considered

- **`SqliteConnection.BackupDatabase` (the online backup API).** It works too, but it copies page
  by page without compacting and restarts when writers interfere.
- **One zip per backup.** Self-contained, but every blob would be repeated in every backup.
- **Restore through an admin endpoint on a running server.** Open connections, Rooms and caches
  would all hold stale state.
