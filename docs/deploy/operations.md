# Operating a Game server

Every Game server has an **Admin API** under `/api/admin/` (ADR 0112): status, metrics, Rooms,
kicks, Server Notices, Backups, Project export and import, and the Audit Log. There is no admin
page yet; the API is the contract, and `curl` is enough. This guide shows each route, how to
protect them, how to scrape metrics, and how to read the Audit Log.

The examples use the Project id `toygame` and these shell variables:

```sh
ADMIN=http://127.0.0.1:5081        # the admin port (below), or the Game's own URL without one
KEY=...                            # an Admin API Key
```

`jq` formats the JSON answers. Every admin answer carries `Cache-Control: no-store`; errors are
`application/problem+json` with a `code` ([errors.md](../errors.md)).

## Access: the `admin` role or an Admin API Key

A request reaches an admin route in one of two ways:

- **An Account with the `admin` role**, through its Access Token (`Authorization: Bearer …`).
  Usernames in `ToyArt:Auth:Admins` get the role when they sign in; an admin can give it to others
  with `PUT /api/admin/accounts/{accountId}/roles`.
- **An Admin API Key** in the header `X-ToyArt-Admin-Key`, for scripts and metrics scrapers. The
  key acts as an admin named `key:<Name>` in the Audit Log.

Admin API Keys are configuration. Each has a name (`[a-z0-9-]{1,40}`) and a secret of at least 32
characters:

```sh
openssl rand -hex 32                                  # a new secret
TOYART__ADMIN__APIKEYS__0__NAME=ops
TOYART__ADMIN__APIKEYS__0__KEY=<the secret>
TOYART__ADMIN__APIKEYS__1__NAME=prometheus
TOYART__ADMIN__APIKEYS__1__KEY=<another secret>
```

Give each script its own key, so the Audit Log tells them apart and one can be removed without
touching the others (remove it from the configuration and restart). Secrets are compared in
constant time and never logged; a start-up error names the setting (`ToyArt:Admin:ApiKeys:1:Key`),
never the value.

| Request                                                      | Answer                                                       |
| ------------------------------------------------------------ | ------------------------------------------------------------ |
| No token, no key                                             | 401                                                          |
| Signed in as a `player` or `editor`                          | 403                                                          |
| Signed in as an `admin`, or a valid key                      | the route's answer                                           |
| A key that matches no configured key                         | 401 [TAE8511](../errors.md#tae8511), counted per IP          |
| Too many wrong keys from one IP in a minute                  | 429 [TAE8502](../errors.md#tae8502) until the minute ends    |
| `ToyArt:Admin:Enabled` is `false`                            | 404 [TAE8505](../errors.md#tae8505): the routes do not exist |
| `ToyArt:Admin:Port` is set and the request uses another port | 404 TAE8505                                                  |

The key header counts only on `/api/admin/*`; on every other route it is ignored. Rejected keys
count against `ToyArt:RateLimits:AuthPerIpPerMinute` (20).

With an Account instead of a key:

```sh
TOKEN=$(curl -s -X POST https://game.example.com/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"<admin username>","password":"<password>"}' | jq -r .accessToken)
curl -s https://game.example.com/api/admin/status -H "Authorization: Bearer $TOKEN" | jq
```

## The admin port

`ToyArt:Admin:Port` limits admin routes to connections that arrive on one local port. Bind that
port to loopback only, and the admin API cannot be reached from outside the machine at all, key
or not: on the public port the routes answer 404 as if they did not exist.

```sh
URLS="http://127.0.0.1:5000;http://127.0.0.1:5081"   # the Game behind a proxy, and the admin port
TOYART__ADMIN__PORT=5081
```

With Kestrel endpoints (which replace `Urls`) add `Kestrel__Endpoints__Admin__Url=http://127.0.0.1:5081`.
In Docker, listen on both ports in the container and publish the admin port to the host's loopback
only: `-e URLS="http://+:8080;http://+:8081" -e TOYART__ADMIN__PORT=8081 -p 8080:8080 -p 127.0.0.1:8081:8081`.
Reach it from your own computer with an SSH tunnel: `ssh -L 5081:127.0.0.1:5081 game.example.com`.

When the admin port is in no listening address, the server logs error
[TAE8510](../errors.md#tae8510) after start ("ToyArt:Admin:Port 5081 is not in Urls") and keeps
running; the admin API is then unreachable.

## Routes

| Method and route                                                    | What it does                                                                    |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `GET /api/admin/status`                                             | Versions, uptime, connections, Rooms, Players, database size, the newest Backup |
| `GET /api/admin/metrics`                                            | Prometheus text format                                                          |
| `GET /api/admin/rooms`                                              | Open Rooms, oldest first                                                        |
| `GET /api/admin/rooms/{roomId}`                                     | One Room with its Players                                                       |
| `POST /api/admin/rooms/{roomId}/players/{playerId}/kick`            | Removes a Player from a Room                                                    |
| `POST /api/admin/broadcast`                                         | Sends a Server Notice to every Player, or to one Room                           |
| `GET /api/admin/backups`, `POST /api/admin/backups`                 | Lists Backups, takes one now                                                    |
| `GET /api/admin/projects/{projectId}/export`                        | Downloads a Project Archive                                                     |
| `POST /api/admin/projects/{projectId}/import?mode=`                 | Imports a Project Archive                                                       |
| `GET /api/admin/audit`                                              | The Audit Log, newest first                                                     |
| `POST /api/admin/gc`                                                | Runs a full garbage collection and answers the live heap (used by the soak)     |
| `PUT /api/admin/accounts/{accountId}/roles`                         | Sets an Account's roles (M06)                                                   |
| `PUT`, `DELETE /api/admin/projects/{projectId}/members/{accountId}` | Project membership (M06)                                                        |

Invalid bodies and query values answer 422 [TAE8512](../errors.md#tae8512) with the field path; an
unknown Room or Player answers 404 [TAE8513](../errors.md#tae8513).

### Status

```sh
curl -s $ADMIN/api/admin/status -H "X-ToyArt-Admin-Key: $KEY" | jq
```

```json
{
  "engineVersion": "0.1.0",
  "protocolVersion": 6,
  "environment": "Production",
  "projectId": "toygame",
  "startedAt": "2026-12-07T05:58:12.417+00:00",
  "uptimeSeconds": 7310,
  "connections": 5,
  "rooms": 2,
  "players": 6,
  "databaseBytes": 1048576,
  "lastBackup": {
    "name": "2026-12-07T06-00-00Z",
    "createdAt": "2026-12-07T06:00:00+00:00",
    "trigger": "scheduled",
    "databaseBytes": 1040384,
    "blobCount": 42
  },
  "process": { "workingSetBytes": 142606336, "gcHeapBytes": 31457280, "gcCollections": 812 }
}
```

`players` counts Local Players too (a connection with guest seats counts once per seat).
`process` is the server process: its working set, the managed heap size after the last garbage
collection and the number of generation-0 collections since start.

### Rooms and kicks

```sh
curl -s $ADMIN/api/admin/rooms -H "X-ToyArt-Admin-Key: $KEY" | jq
curl -s $ADMIN/api/admin/rooms/<roomId> -H "X-ToyArt-Admin-Key: $KEY" | jq '.players'
```

A Room lists `roomId`, `kind` (`room` or `openWorld`), `level`, `isPrivate`, `joinCode`, `players`,
`maxPlayers`, `createdAt` and `responding`. Room state is read on each Room's own thread; a Room
that does not answer within 2 s is listed with `responding: false` and no Players, which points at
a stuck Rule Handler. The detail lists each Player with `playerId`, `accountId`, `displayName`,
`guest`, `guestSeats`, `connectionId` (null while the Player is reconnecting), `joinedAt` and
`rttMs`. `tick` is the Room Tick time over the last 600 Ticks (`meanMs`, `p95Ms`, `maxMs`) and
`tickProfile` the same per Tick phase (`messages`, `actions`, `simulation`, `interest`,
`snapshots`, `persistence`, `other`); both are null when the Room does not answer.

```sh
curl -s -X POST $ADMIN/api/admin/rooms/<roomId>/players/<playerId>/kick \
  -H "X-ToyArt-Admin-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"reason":"Please keep the chat friendly."}'
# → 204
```

The Player's connection closes with [TAE8514](../errors.md#tae8514) and the reason (at most 200
characters; "Removed by an admin." without one); the engine's kicked Screen shows it. A connection
with guest seats loses all of them. The Player cannot resume; signing in again and joining is
allowed (a kick is not a ban).

### Server Notices

A Server Notice is a short message from the operator that every Player sees as a toast:

```sh
curl -s -X POST $ADMIN/api/admin/broadcast \
  -H "X-ToyArt-Admin-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"text":"The server restarts in 5 minutes for an update."}'
# → {"delivered":6}

# only one Room
curl -s -X POST $ADMIN/api/admin/broadcast \
  -H "X-ToyArt-Admin-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"text":"Last round!","roomId":"<roomId>"}'
```

`text` is 1 to 512 characters. `delivered` is the number of connections it was sent to. Games can
show notices their own way: [multiplayer.md](../multiplayer.md#server-notices).

### Backups

```sh
curl -s $ADMIN/api/admin/backups -H "X-ToyArt-Admin-Key: $KEY" | jq '.backups[0]'
curl -s -X POST $ADMIN/api/admin/backups -H "X-ToyArt-Admin-Key: $KEY" | jq
# → 201 {"name":"2026-12-07T08-03-41Z","createdAt":"…","trigger":"admin","databaseBytes":…,"blobCount":42}
```

409 [TAE8516](../errors.md#tae8516) while another Backup runs, 500 [TAE8515](../errors.md#tae8515)
when it fails. Take one before every upgrade. Schedule, retention, copying and restore:
[backups.md](backups.md).

## Project export and import

A **Project Archive** is a zip of a Project's content: every Project Document at its current
Revision, the Asset records and the uploaded Asset bytes (ADR 0115). It moves content between
servers (staging to production, production back to a developer's machine) without touching
Accounts, Game Worlds or saves.

```sh
# Export from server A (the file name is <projectId>-<yyyyMMdd-HHmmss>.toyart.zip)
curl -s -OJ $ADMIN_A/api/admin/projects/toygame/export -H "X-ToyArt-Admin-Key: $KEY_A"

# Import into server B
curl -s -X POST "$ADMIN_B/api/admin/projects/toygame/import?mode=merge" \
  -H "X-ToyArt-Admin-Key: $KEY_B" -H 'Content-Type: application/zip' \
  --data-binary @toygame-20261207-080341.toyart.zip | jq
```

```json
{
  "documents": { "created": 2, "updated": 5, "deleted": 0, "unchanged": 31 },
  "assets": { "added": 1, "updated": 0, "unchanged": 12 }
}
```

- The route names the target server's own Project id (another id answers 404 TAE8809); the archive
  may come from a Project with another id.
- `mode=merge` (the default) adds and updates; `mode=replace` also deletes the documents and Asset
  records the archive does not have. Unchanged documents get no new Revision.
- Every save is a normal Revision whose author is the importing admin, so the editor's history
  shows it and editors with the old Revision open get the usual conflict on their next save.
- The whole archive is checked before anything is written: entry names, hashes, Asset IDs and the
  canonical form of every document. A problem answers 422 [TAE8519](../errors.md#tae8519) with the
  entry name in `path`; nothing is changed. An archive over `ToyArt:Admin:MaxImportBytes` (1 GiB by
  default) answers 413 [TAE8520](../errors.md#tae8520).
- Importing into a Development server in files mode writes the documents and uploads into the
  Game's Content Folder, so content edited on a deployed server can be committed to git.

## Metrics and Prometheus

`GET /api/admin/metrics` answers the Prometheus text format (version 0.0.4) with every instrument
of the engine meter `ToyArtEngine` and the .NET runtime meter. It is an admin route like the
others, so a scraper needs an Admin API Key. Prometheus 3 sends the header through `http_headers`:

```yaml
# prometheus.yml
scrape_configs:
  - job_name: toygame
    metrics_path: /api/admin/metrics
    scrape_interval: 30s
    static_configs:
      - targets: ["127.0.0.1:5081"] # the admin port
    http_headers:
      X-ToyArt-Admin-Key:
        files: ["/etc/prometheus/toygame-admin-key"]
```

The series an operator watches first:

| Series                                             | Meaning                                                         |
| -------------------------------------------------- | --------------------------------------------------------------- |
| `toyart_build_info{version,protocol}`              | Always 1; the engine and protocol version of the running server |
| `toyart_uptime_seconds`                            | Seconds since start                                             |
| `toyart_players_online`, `toyart_connections_open` | Players (with guest seats) and realtime connections             |
| `toyart_rooms_active{kind}`                        | Open Rooms (`room`, `openWorld`)                                |
| `toyart_room_tick_duration_ms_count`, `_sum`       | Room Ticks; `sum / count` is the mean Tick time                 |
| `toyart_room_tick_phase_duration_ms{phase}`        | Tick time per phase, the same phases as a Room's `tickProfile`  |
| `toyart_room_tick_late_total`                      | Rooms that fell behind their tick rate                          |
| `toyart_backups_total{result,trigger}`             | Backups by `success`/`failure` and `scheduled`/`admin`          |
| `toyart_backup_duration_ms_count`, `_sum`          | Backup durations                                                |
| `toyart_audit_entries_total{action}`               | Audit Log entries by action                                     |
| `toyart_auth_signins_total{provider,result}`       | Sign-ins, including `failure` and `locked`                      |
| `toyart_persistence_failures_total`                | Failed Game World writes                                        |

Names follow the instrument names of the server README with `.` turned into `_`, a unit suffix
(`_ms`, `_bytes`, `_seconds`) and `_total` on counters; histograms are summaries with `_count` and
`_sum` only. To export through OpenTelemetry instead, register the meter `ToyArtEngine` with your
own exporter ([server README](../../server/src/ToyArtEngine.Server/README.md#logging-and-metrics)).

## The Audit Log

The server records every admin action and every content change in the Audit Log, a table of the
database kept `ToyArt:Audit:RetentionDays` days (90 by default; `0` keeps entries forever; pruned
at start and once a day). Each entry has the time, the actor (an Account's username, `system`, or
`key:<Name>`), the action, its target, details as JSON, and the client IP after forwarded headers.

| Action                    | When                                                     |
| ------------------------- | -------------------------------------------------------- |
| `account.roles.set`       | An admin set an Account's roles                          |
| `account.roles.bootstrap` | A username in `Auth:Admins` signed in and gained `admin` |
| `project.member.set`      | An admin added a Project member or changed their role    |
| `project.member.remove`   | An admin removed a Project member                        |
| `project.document.save`   | A Project Document was created or updated                |
| `project.document.delete` | A Project Document was deleted                           |
| `project.asset.upload`    | An Asset was uploaded                                    |
| `project.asset.delete`    | An Asset was deleted                                     |
| `project.export`          | A Project Archive was exported                           |
| `project.import`          | A Project Archive was imported (one entry per import)    |
| `room.kick`               | A Player was kicked                                      |
| `broadcast`               | A Server Notice was sent                                 |
| `backup.create`           | A Backup was taken (`system` for the scheduler)          |
| `server.gc`               | A full garbage collection was run through the admin API  |

Refused and failed requests (4xx) and conflicting saves write no entry. Reading routes (`status`,
`metrics`, `rooms`, `backups` lists, `audit`) are not recorded.

```sh
# The newest 100 entries
curl -s "$ADMIN/api/admin/audit" -H "X-ToyArt-Admin-Key: $KEY" | jq '.entries[]'

# Only kicks, 20 at a time
curl -s "$ADMIN/api/admin/audit?action=room.kick&limit=20" -H "X-ToyArt-Admin-Key: $KEY" | jq

# Every Project change: an action prefix ends in "."
curl -s "$ADMIN/api/admin/audit?action=project." -H "X-ToyArt-Admin-Key: $KEY" \
  | jq -r '.entries[] | [.at, .actorName, .action, .target] | @tsv'

# The next page: pass "next" of the previous answer as "before"
curl -s "$ADMIN/api/admin/audit?before=1234" -H "X-ToyArt-Admin-Key: $KEY" | jq
```

`limit` is 1 to 500 (default 100). `next` is null on the last page. An entry looks like this:

```json
{
  "id": 1234,
  "at": "2026-12-07T08:03:41.0000000Z",
  "actorId": null,
  "actorName": "key:ops",
  "action": "room.kick",
  "target": "<roomId>",
  "details": {
    "accountId": "<accountId>",
    "playerId": 3,
    "reason": "Please keep the chat friendly."
  },
  "ip": "127.0.0.1"
}
```

The Audit Log is in the database, so Backups hold it too. A failed audit write is logged as an
error and does not undo the operation it records.

## Logs

Outside Development the server logs JSON lines to the console (`Logging:Json` switches it); under
`systemd` read them with `journalctl -u toygame`, in Docker with `docker logs`. Tokens and keys are
never logged. Lines worth an alert: TAE8515 (Backup failed), TAE8510 (admin port not bound),
"The audit entry … could not be written", and TAE8504 (unhandled exception).

## Tested

Not yet followed by hand; recorded here when done. The routes are covered automatically by the
xUnit tests in `server/tests/ToyArtEngine.Server.Tests/Admin/`, `Audit/`, `Backups/` and
`Projects/` (the CI `dotnet` job), and `deno task server:smoke` checks `/api/admin/status` with an
Admin API Key on an admin port of the published Native AOT binary (the CI `aot` job). The
Prometheus configuration above has not been run yet.
