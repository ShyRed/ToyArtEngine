# Backups and restore

The Game server takes Backups by itself: a consistent snapshot of the SQLite database plus a copy
of every Asset blob it references (ADR 0113). A Backup restores only into a fresh server, at start,
before the database migrations run. This guide covers what a Backup holds, how to schedule and keep
them, how to copy them off the machine, and how to restore one.

## What a Backup holds

| Held                                                                              | Not held                                                                                |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Accounts (registered and guest), roles, Sessions                                  | The Content Folder in files mode: it is the Game's source and lives in git              |
| Project revisions saved in database mode, Asset records                           | The binary and `appsettings.json`: rebuild them from the Game's repository              |
| Game Worlds: Networked Entities, Edit Layers, Flags; Player saves and inventories | Secrets: the signing key and Admin API Keys are configuration, keep them separately     |
| The Critical Data cache, the audit log                                            | State not yet flushed: Game Worlds are written every 10 s (`Persistence:FlushInterval`) |
| The Asset bytes (`Storage:DataRoot/blobs/`) every Asset record names              | The server log                                                                          |

## Layout

```text
<Backups:Directory>/
  blobs/<first 2 hex>/<sha256>     Asset bytes, shared by every Backup (content-addressed)
  2026-12-07T06-00-00Z/            one Backup, named by its UTC start time
    toyart.db                      the database snapshot (VACUUM INTO)
    backup.json                    the manifest, written last
```

`backup.json` names the engine version, the database schema version, the snapshot's size and
SHA-256, and every blob the snapshot references. A folder without `backup.json` is incomplete (the
server stopped while writing it): it is never listed or restored, and the next prune deletes it.
Blobs are shared, so seven Backups of a Project with 2 GB of uploads use about 2 GB for blobs, not
14 GB. **A Backup folder alone cannot be restored: it needs the `blobs/` folder next to it.**

## Schedule and retention

| Setting                      | Default                | Meaning                                                                        |
| ---------------------------- | ---------------------- | ------------------------------------------------------------------------------ |
| `ToyArt:Backups:Enabled`     | on outside Development | Run the scheduler (`true`/`false` to force it)                                 |
| `ToyArt:Backups:Directory`   | `toyart-backups`       | Where Backups go, relative to the content root (Docker image: `/data/backups`) |
| `ToyArt:Backups:Interval`    | `06:00:00`             | Time between scheduled Backups (at least 1 min)                                |
| `ToyArt:Backups:Keep`        | `7`                    | Complete Backups kept; older ones and blobs no kept Backup names are deleted   |
| `ToyArt:Backups:RestoreFrom` | none                   | A Backup folder to restore at start (below)                                    |

The first scheduled Backup runs one `Interval` after start, not at start, so a server that restarts
often does not fill the disk. A Backup on demand is `POST /api/admin/backups`
([operations.md](operations.md#backups)); it works whether or not the scheduler is on, and answers
409 [TAE8516](../errors.md#tae8516) while another Backup runs. Each Backup is logged:

```text
Backup 2026-12-07T06-00-00Z taken: 1048576 database bytes, 42 blobs (3 copied) in 180 ms
```

A failed Backup logs [TAE8515](../errors.md#tae8515), deletes its partial folder and leaves the
scheduler running. Taking a Backup does not stop the server: Players keep playing while the
snapshot is written. `GET /api/admin/status` shows the newest Backup (`lastBackup`), and the
metrics `toyart_backups_total{result="failure"}` and `toyart_backup_duration_ms` show failures and
durations to a monitoring system.

## Copying Backups off the machine

Backups on the same disk do not survive a lost disk or a deleted VPS. Copy the whole backup folder,
`blobs/` included, to another machine on a schedule. Copying is safe while the server runs: a
Backup's files appear under temporary names first and `backup.json` is written last, and blobs
never change once written.

```sh
# A nightly job on another machine: pull the folder (rsync keeps it incremental)
rsync -a --delete game.example.com:/var/lib/toygame/backups/ /srv/backups/toygame/
```

With `--delete` the copy mirrors the server's retention; without it, the copy keeps every Backup
and the blobs they name. For a cloud bucket, sync the same folder with the provider's tool
(`aws s3 sync`, `rclone sync`). In Docker the folder is `/data/backups` inside the volume; copy it
with a container that mounts the same volume:

```sh
docker run --rm -v toygame-data:/data:ro -v "$PWD":/out alpine \
  tar -C /data -czf /out/toygame-backups.tgz backups
```

## Restore

A restore fills a server that has **no database file yet**. It never overwrites one.

1. Stop the server, or prepare a new machine.
2. Move the existing database out of the way (it is `Storage:DatabasePath`; also its `-wal` and
   `-shm` files), or start from an empty data folder.
3. Put the Backup folder and the `blobs/` folder next to each other where the server can read them.
4. Start the server once with `ToyArt:Backups:RestoreFrom` set to the Backup folder (absolute, or
   relative to the content root):

   ```sh
   TOYART__BACKUPS__RESTOREFROM=/var/lib/toygame/backups/2026-12-07T06-00-00Z ./ToyGame.Server
   ```

5. Check the log for `restored backup 2026-12-07T06-00-00Z (42 blobs)`, then remove the setting.

The restore checks the snapshot against the SHA-256 in `backup.json`, copies it to `DatabasePath`,
and copies every listed blob from `<RestoreFrom>/../blobs/` into `Storage:DataRoot`, checking each
hash. Then the server starts as usual and the migrations bring an older Backup forward to the
current schema. A Backup taken by a newer engine than the server fails with
[TAE8702](../errors.md#tae8702).

| Log                                                     | Meaning                                                                                                                                        |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| warning [TAE8518](../errors.md#tae8518)                 | `RestoreFrom` is set but the database file exists: nothing was restored, the server runs on the existing database. Remove the setting.         |
| error [TAE8517](../errors.md#tae8517), the server stops | The manifest is missing, the snapshot or a blob is missing or does not match its hash. The copied database is deleted again, so fix and retry. |

Leaving `RestoreFrom` set after a successful restore is harmless (every later start logs TAE8518),
but remove it so a future empty data folder is not filled from an old Backup by accident.

### Docker

Restore into a new volume: copy the Backup and `blobs/` into it, then start the container once with
the setting.

```sh
docker volume create toygame-restored
docker run --rm -v toygame-restored:/data -v /srv/backups/toygame:/in:ro alpine \
  sh -c 'mkdir -p /data/backups && cp -a /in/. /data/backups/ && chown -R 1654:1654 /data'
docker run -d --name toygame -p 8080:8080 -v toygame-restored:/data \
  -e TOYART__AUTH__SIGNINGKEY=<the same key> \
  -e TOYART__BACKUPS__RESTOREFROM=/data/backups/2026-12-07T06-00-00Z toygame
```

`1654` is the user id of `app` in the .NET images. Use the same signing key as the old server, or
every Player has to sign in again.

## Moving one Project instead

A Backup moves a whole server. To move only the Project's content (documents and uploaded Assets)
to another server that keeps its own Accounts and Game Worlds, use a Project Archive
([operations.md](operations.md#project-export-and-import)).

## Tested

Not yet followed by hand; recorded here when done. The restore path is covered automatically by
the xUnit test `Backups/BackupRestoreTests.cs` (the CI `dotnet` job on Ubuntu x64, Ubuntu arm64 and
Windows): a server in database mode with Accounts, saved documents, uploaded Assets, a Game World
with Edit Layers and Flags, and Player saves takes a scheduled Backup, and a new server restores
it with `RestoreFrom` with every table row and blob identical. The `rsync` and Docker commands
above have not been run yet.
