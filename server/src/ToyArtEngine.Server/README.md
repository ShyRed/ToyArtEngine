# ToyArtEngine.Server

ASP.NET Core class library that turns a web app into a ToyArtEngine Game server. One origin serves
the built client, the HTTP API and the health endpoints; state lives in one SQLite file plus a
content-addressed blob folder. The library is Native AOT compatible (`IsAotCompatible=true`):
source-generated JSON, the configuration binder source generator, the Request Delegate Generator,
no reflection and no runtime code generation. The binding contracts are
[m06-runtime-api.md](../../../docs/architecture/m06-runtime-api.md) and, for the realtime endpoint
and Rooms, [m09-runtime-api.md](../../../docs/architecture/m09-runtime-api.md); the reasons are in ADRs
[0056](../../../docs/adr/0056-accounts-players-and-connections-are-separate.md)–[0060](../../../docs/adr/0060-project-content-files-in-development-revisions-in-production.md)
and [0068](../../../docs/adr/0068-typed-messagepack-codec-and-a-protocol-lock.md)–[0071](../../../docs/adr/0071-replication-quantized-transforms-and-opaque-components.md).

```csharp
var builder = WebApplication.CreateSlimBuilder(args);
builder.AddToyArtEngine(options => options.MaxPlayersPerRoom = 16)
    .UseEmbeddedClient(typeof(Program).Assembly);

var app = builder.Build();
app.MapToyArtEngine(); // migrations, middleware, /healthz, /readyz, /api/..., /ws
app.MapGet("/api/game/hello", () => "hi").RequireAuthorization(ToyArtPolicies.Player);
app.Run();
```

`AddToyArtEngine` works on `WebApplication.CreateSlimBuilder` and may be called once (a second call
throws `InvalidOperationException`). `MapToyArtEngine` runs the database migrations synchronously,
adds the middleware and maps every engine endpoint; call it after `Build()` and before the Game's
own endpoints.

## Public API

| Type or member                                     | Purpose                                                                                                           |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `ToyArtEngineHostingExtensions.AddToyArtEngine`    | Binds and validates `ToyArtOptions`, registers storage, auth, Projects, Assets, health, rate limits, compression. |
| `ToyArtEngineHostingExtensions.MapToyArtEngine`    | Runs migrations, adds the pipeline (below) and maps the engine endpoints.                                         |
| `ToyArtEngineBuilder`                              | Returned by `AddToyArtEngine`: `Services`, `Configuration`, `Environment` and the methods below.                  |
| `ToyArtEngineBuilder.UseEmbeddedClient`            | Serves the client from embedded resources whose names start with a prefix (default `toyart-client/`).             |
| `ToyArtEngineBuilder.AddAuthProvider<T>`           | Adds a sign-in method (`IAuthProvider`); same as registering it in DI.                                            |
| `ToyArtEngineBuilder.AddReadinessCheck<T>`         | Adds a `/readyz` check (`IReadinessCheck`); same as registering it in DI.                                         |
| `ToyArtOptions` and its sub-options                | The `ToyArt` configuration section (keys below), including `RealtimeOptions` and `RealtimeValidationOptions`.     |
| `Realtime.RealtimeEndpoints.Path`                  | `"/ws"`: the realtime endpoint (WebSocket, `toyart-msgpack` or `toyart-json`).                                    |
| `Auth.IAuthProvider`, `AuthProviderRequest/Result` | A way to sign in; built in: `password`. `IAccountLinks` finds or creates the Account of an external identity.     |
| `Auth.IBreachedPasswordCheck`                      | Optional breached-password list; none is registered by default.                                                   |
| `Auth.ToyArtPolicies`                              | Policy names for `RequireAuthorization`: `Player`, `ProjectViewer`, `ProjectEditor`, `Admin`.                     |
| `Accounts.IAccountDirectory`, `AccountInfo`        | Read-only Account lookup for Game code.                                                                           |
| `Health.IReadinessCheck`                           | A condition `/readyz` waits for.                                                                                  |
| `Hosting.ToyArtProblem`, `ToyArtProblemItem`       | The `application/problem+json` body of every error answer.                                                        |
| `Diagnostics.ToyArtMetrics`                        | The engine's metric instruments (meter `ToyArtEngine`), a DI singleton.                                           |
| `Security.ToyArtSecurityDefaults`                  | `ContentSecurityPolicy`: the default CSP of served HTML.                                                          |
| `EngineVersion.Current`                            | Engine version string without build metadata.                                                                     |

Every JSON DTO is registered in `ToyArtJsonContext` (source-generated). Repositories, stores and
validators are `internal`; only `Storage/` touches SQL, always with parameters.

### Extension points

| Extension                          | How                                                                                                                        |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Services                           | `builder.Services.Add…` as usual, after `AddToyArtEngine`.                                                                 |
| HTTP endpoints                     | `app.MapGet("/api/game/…", …).RequireAuthorization(ToyArtPolicies.Player)`; the `/api/game/` prefix is reserved for Games. |
| Sign-in methods                    | `IAuthProvider` through `AddAuthProvider<T>()` or DI.                                                                      |
| Readiness                          | `IReadinessCheck` through `AddReadinessCheck<T>()` or DI.                                                                  |
| Rule Handlers, Critical Generators | Their interfaces arrive with M10 and M12 and register the same way.                                                        |

Every endpoint declares a policy: `AllowAnonymous()` or one of `ToyArtPolicies.*`. A test fails on
an engine endpoint without one.

## Configuration

All engine settings live in the section `ToyArt` (`appsettings.json`,
`appsettings.<Environment>.json`, environment variables, command line, user secrets in
Development). Environment variables use the double-underscore form, case-insensitively:
`ToyArt:Auth:SigningKey` is `TOYART__AUTH__SIGNINGKEY`. Options are validated once at startup; every
problem is listed in one **TAE8503** (`- <path>: <message>` lines).

| Key                                       | Default                       | Meaning                                                                                     |
| ----------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------- |
| `Storage:DatabasePath`                    | `toyart.db`                   | SQLite file, relative to the content root.                                                  |
| `Storage:DataRoot`                        | `toyart-data`                 | Blob folder for uploads (never inside the web root).                                        |
| `Auth:SigningKey`                         | none                          | Base64 HMAC key, at least 32 bytes. Required outside Development and Testing (**TAE8501**). |
| `Auth:PreviousSigningKey`                 | none                          | Still accepted when validating access tokens (key rotation).                                |
| `Auth:AccessTokenLifetime`                | `00:15:00`                    | Access token lifetime.                                                                      |
| `Auth:RefreshTokenLifetime`               | `30.00:00:00`                 | Refresh token (cookie) lifetime.                                                            |
| `Auth:PasswordIterations`                 | `600000`                      | PBKDF2-HMAC-SHA256 iterations; lower values are rejected.                                   |
| `Auth:PasswordMinLength`                  | `10`                          | Minimum password length (at most 128).                                                      |
| `Auth:LockoutThreshold`                   | `5`                           | Consecutive failed sign-ins before the first lockout.                                       |
| `Auth:LockoutBase` / `Auth:LockoutMax`    | `00:00:30` / `00:15:00`       | First lockout, doubled per further failure up to the maximum.                               |
| `Auth:Admins`                             | `[]`                          | Usernames that receive the `admin` role when they sign in.                                  |
| `Auth:DevelopmentEditors`                 | `true`                        | Development only: every Account may edit the Project.                                       |
| `Project:Id`                              | `game`                        | The one Project this server hosts (`[a-z0-9][a-z0-9-]{0,39}`).                              |
| `Project:ContentRoot`                     | none                          | The Game's content folder (files mode: read and write; database mode: read-only base).      |
| `Project:Storage`                         | files in Development, else db | `files` or `database`.                                                                      |
| `Uploads:MaxBytes`                        | `52428800` (50 MB)            | Largest upload.                                                                             |
| `Uploads:MaxImageDimension`               | `8192`                        | Largest image side in pixels.                                                               |
| `RateLimits:PerIpPerMinute`               | `600`                         | Every request per client IP (health and the dev proxy exempt).                              |
| `RateLimits:AuthPerIpPerMinute`           | `20`                          | Guest, register, login and refresh per client IP.                                           |
| `RateLimits:PerAccountPerMinute`          | `300`                         | Authenticated `/api` requests per Account.                                                  |
| `RateLimits:UploadsPerAccountPerMinute`   | `30`                          | Uploads per Account.                                                                        |
| `Security:ContentSecurityPolicy`          | the engine default            | CSP of served HTML (`ToyArtSecurityDefaults.ContentSecurityPolicy`).                        |
| `Security:Hsts`                           | `true`                        | HSTS on HTTPS responses outside Development.                                                |
| `Client:Directory`                        | none                          | A folder with the built client; wins over an embedded client.                               |
| `Dev:ViteUrl`                             | `http://localhost:5173`       | Development: where Vite listens (the dev proxy target).                                     |
| `Dev:ViteCommand`, `ViteArguments`        | none, `[]`                    | Development: command that starts Vite when nothing answers on `ViteUrl`.                    |
| `Dev:ViteWorkingDirectory`                | none                          | Working directory of `ViteCommand`, relative to the content root.                           |
| `Logging:Json`                            | JSON outside Development      | JSON console logs (`true`/`false`).                                                         |
| `Realtime:*`                              | see below                     | The realtime endpoint, Rooms and the owned-update sanity checks.                            |
| `MaxPlayersPerRoom`, `MaxPlayersPerWorld` | `8`, `64`                     | Unchanged since M00; used from M09.                                                         |
| `TickRateHz`, `ChunkSizeMeters`           | `20`, `64`                    | Room tick rate (at most 240) and Chunk edge in whole metres; sent in `Welcome`.             |

### Realtime (`ToyArt:Realtime`)

| Key                           | Default    | Meaning                                                                                  |
| ----------------------------- | ---------- | ---------------------------------------------------------------------------------------- |
| `Mode`                        | `Rooms`    | `Rooms` or `SinglePlayer` (every Player gets a private one-Player Room; no listing/join) |
| `MaxRooms`                    | `100`      | Open Rooms per process (**TAE8910** beyond)                                              |
| `MaxConnections`              | `1000`     | Open realtime connections (`Refused serverFull` beyond)                                  |
| `EmptyRoomTimeout`            | `00:01:00` | A Room with no Players (connected or in grace) closes after this                         |
| `ResumeGrace`                 | `00:01:00` | A dropped Player keeps its seat and Entities this long (Resume Tokens)                   |
| `HelloTimeout`                | `00:00:05` | No `Hello` within this: `Refused helloTimeout` (**TAE8903**)                             |
| `HeartbeatInterval`           | `00:00:05` | Ping interval sent to clients in `Welcome` (at least 100 ms)                             |
| `Timeout`                     | `00:00:15` | Silence before either side closes (at least 1 s)                                         |
| `MaxMessageBytes`             | `65536`    | Largest client message; larger closes with 1009 (**TAE8904**); at least 1024             |
| `MaxMessageDepth`             | `12`       | Nesting limit, envelope included (2 to 256); deeper is **TAE8905**                       |
| `MaxMessagesPerSecond`        | `120`      | Per connection, burst twice that; 2 s over the limit disconnects (**TAE8913**)           |
| `MaxComponentBytes`           | `4096`     | Largest opaque Component blob (1 to 4096, the schema's cap); larger: **TAE8912**         |
| `AllowedOrigins`              | `[]`       | Extra browser origins for `/ws` (`http(s)://host[:port]`, case-insensitive)              |
| `AllowJsonDebug`              | null       | `toyart-json` allowed; null = Development only (**TAE8915** otherwise)                   |
| `SlowConsumerTimeout`         | `00:00:05` | Snapshots skipped this long disconnect the connection (**TAE8914**)                      |
| `Validation:MaxSpeed`         | `50`       | m/s before the tolerance                                                                 |
| `Validation:SpeedTolerance`   | `1.25`     | Factor on `MaxSpeed`                                                                     |
| `Validation:SpeedSlack`       | `0.5`      | Metres added per update                                                                  |
| `Validation:TeleportDistance` | `10`       | Metres in one update that count as a teleport                                            |
| `Validation:ClientTeleports`  | `Allow`    | `Allow` (teleport-flagged updates accepted, rate-limited) or `Deny`                      |
| `Validation:TeleportCooldown` | `00:00:01` | Minimum time between accepted teleports of one Entity                                    |
| `Validation:MaxAltitude`      | `2000000`  | Metres; a larger absolute height is corrected as `outOfBounds`                           |

`MaxPlayersPerRoom` is the seat count of a Room in `Rooms` mode. Every problem of this section is
part of the one **TAE8503** at startup (non-positive numbers and spans, an unknown `Mode` or
`ClientTeleports`, origins that are not `http(s)://host[:port]`).

A missing signing key in Development or Testing generates a random key per process and logs a
warning (access tokens do not survive a restart; refresh cookies do). Generate a key with
`openssl rand -base64 32`. Keys and passwords are never logged.

## Pipeline

`MapToyArtEngine` builds this order: migrations (a failure stops startup with **TAE8701**, a
database newer than the server with **TAE8702**), forwarded headers when
`ASPNETCORE_FORWARDEDHEADERS_ENABLED` is set, the exception handler (500 **TAE8504**), security
headers, HSTS (HTTPS outside Development), Brotli and gzip compression, routing, WebSockets
(every environment: `/ws`, and in Development the HMR socket of the dev proxy), authentication,
the rate limiter (after authentication,
because the per-Account limits need the Account), authorization, the client fallback and the
endpoints. The client fallback acts only on requests that matched no endpoint (Game endpoints
mapped after `MapToyArtEngine` included): the dev proxy in Development, otherwise client files with
an SPA fallback. Unknown `/api/*` paths always answer a 404 problem (**TAE8505**).

Every error answer is `application/problem+json` with a stable `code`:

```json
{
  "type": "https://github.com/ShyRed/ToyArtEngine/blob/main/docs/errors.md#tae8603",
  "title": "Weak password",
  "status": 422,
  "code": "TAE8603",
  "detail": "The password does not meet the password policy.\nWhy: …\nFix: …",
  "problems": [{ "path": "password", "message": "must have at least 10 characters" }]
}
```

The codes TAE8501–TAE8916 are listed in [docs/errors.md](../../../docs/errors.md).

## Endpoints

| Method and route                                             | Policy               | Answer                                                                                    |
| ------------------------------------------------------------ | -------------------- | ----------------------------------------------------------------------------------------- |
| `GET/HEAD /healthz`                                          | anonymous            | 200 `{"status":"ok"}` while the process serves requests                                   |
| `GET/HEAD /readyz`                                           | anonymous            | 200 `{"status":"ready","checks":[…]}` when every check passes, else 503 `"unready"`       |
| `POST /api/auth/guest`                                       | anonymous            | `{ displayName?, persistent? }` → 201 session + refresh cookie (none with `false`)        |
| `POST /api/auth/register`                                    | anonymous            | `{ username, password, displayName? }` → 201 session + cookie                             |
| `POST /api/auth/login`                                       | anonymous            | `{ provider? = "password", username, password }` → 200 session + cookie                   |
| `POST /api/auth/refresh`                                     | cookie + CSRF header | → 200 session + rotated cookie; 204 without a cookie (no session)                         |
| `POST /api/auth/logout`                                      | cookie + CSRF header | → 204, session revoked, cookie cleared                                                    |
| `POST /api/auth/upgrade`                                     | `Player` (guests)    | `{ username, password, displayName? }` → 200 session; keeps the Account id and its data   |
| `GET`, `PATCH /api/account`                                  | `Player`             | the Account (`PATCH { displayName }`)                                                     |
| `GET`, `PUT /api/account/settings`                           | `Player`             | the Account's `settings` document for this Project (204 when none)                        |
| `PUT /api/admin/accounts/{accountId}/roles`                  | `Admin`              | `{ roles: ["editor", "admin"] }` → 200 Account                                            |
| `PUT`, `DELETE /api/admin/projects/{projectId}/members/{id}` | `Admin`              | `{ role: "editor" \| "viewer" }` → 204                                                    |
| `GET /api/projects/{projectId}/documents?prefix=level.`      | `ProjectViewer`      | `{ documents: [{ id, type, revision, source }] }`                                         |
| `GET /api/projects/{projectId}/documents/{assetId}`          | `ProjectViewer`      | canonical JSON with `ETag: "<revision>"`                                                  |
| `PUT /api/projects/{projectId}/documents/{assetId}`          | `ProjectEditor`      | `If-None-Match: *` (create) or `If-Match: "<revision>"` (update); stale → 409 **TAE8805** |
| `DELETE /api/projects/{projectId}/documents/{assetId}`       | `ProjectEditor`      | `If-Match` required → 204                                                                 |
| `GET /api/projects/{projectId}/documents/{assetId}/history`  | `ProjectViewer`      | `{ source: "git" \| "database", revisions: […] }`, newest first                           |
| `POST /api/projects/{projectId}/assets`                      | `ProjectEditor`      | raw body + `X-ToyArt-File-Name` (and optional `X-ToyArt-Asset-Id`) → 201 Asset            |
| `GET /api/projects/{projectId}/assets[/{assetId}]`           | `ProjectViewer`      | the Asset list, or one Asset's bytes                                                      |
| `GET /api/projects/{projectId}/blobs/sha256-{hex}`           | `ProjectViewer`      | content-addressed bytes, cached immutably                                                 |
| `DELETE /api/projects/{projectId}/assets/{assetId}`          | `ProjectEditor`      | 204; the blob goes when nothing else references it                                        |
| `GET /ws`                                                    | anonymous (`Hello`)  | WebSocket; foreign `Origin` 403 **TAE8901**; no upgrade or subprotocol 400 **TAE8903**    |

A session answer is `{ "accessToken", "expiresIn", "account": { "id", "displayName", "username",
"guest", "roles", "createdAt", "lastSeenAt" } }`. Access tokens travel only in
`Authorization: Bearer …`; the refresh token only in the httpOnly `toyart_refresh` cookie
(`SameSite=Strict`, `Path=/api/auth`). `refresh` and `logout` need the header `X-ToyArt-Csrf: 1`.
Passwords are hashed with PBKDF2-HMAC-SHA256 (600,000 iterations); five failed sign-ins lock an
Account for 30 s, doubling up to 15 min.

`persistent: false` (tab-scoped guests, `deno task dev --clients N`) creates the guest and answers
an Access Token without a refresh cookie: the Session cannot be refreshed, and the realtime
connection resumes with Resume Tokens instead.

## Realtime and Rooms

One WebSocket per client at `/ws` (`RealtimeEndpoints.Path`), one protocol message per frame:
`toyart-msgpack` (binary frames, the generated `ToyArtEngine.Protocol` codec with its
source-generated resolver) or `toyart-json` (text frames, the JSON debug form). The endpoint is
anonymous because the first message, `Hello`, authenticates: a live Resume Token resumes its
Player, otherwise the Access Token must be valid, its Session not revoked and its Account present.
`Welcome` answers with the Player id (per process, from 1), a fresh single-use Resume Token (stored
only hashed) and the server settings; a different `protocolVersion` gets `Refused versionMismatch`
(**TAE8902**).

Every client message is received with the byte cap, decoded with the depth limit and validated
against the schema before anything else sees it (SEC-03); then the per-connection rate limit
applies. `Ping` is answered at once, Room requests go to the Room manager, owned updates to the
Player's Room. Sends go through one ordered queue; Snapshots are skipped (not dropped) when it is
half full.

Rooms (`ListRooms`, `CreateRoom`, `JoinRoom` by id or Join Code, `QuickJoin`, `LeaveRoom`) run one
Level each. Seats are reserved under one lock; a second Player of the same Account replaces the
first (**TAE8916**). Each Room ticks on its own loop at `TickRateHz` on absolute deadlines and is
changed only by its Tick: it drains its inbox, expires grace windows, and sends every member a delta
Snapshot against what that member was last sent (full after a join or resume). On join the Room
creates the Player Character record (Net Id, Owner, unplaced); the Owner's first owned update
places it. Owned updates for Entities the sender does not own are dropped and logged (**TAE8906**);
implausible ones (speed, teleport distance, altitude) get a `Correction` with the last accepted
state (**TAE8907**). Component blobs are stored opaque, never decoded. On host stop every client
gets `Disconnect serverShutdown` (best effort within 2 s).

Project documents are stored in the Game's content folder in **files mode** (the Development
default: the server writes canonical JSON that `deno task assets:check` accepts, so edits land in
git) and as SQLite revisions over the shipped content in **database mode** (the default otherwise).
Uploads (PNG, JPEG, WebP, KTX2, GLB, self-contained glTF) are sniffed by magic bytes and checked for
size, image dimensions and glTF structure before anything is stored; in files mode they are also
written to `content/source/uploads/` with an Asset Sidecar.

## Security headers and rate limits

Every response carries `X-Content-Type-Options: nosniff`,
`Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: SAMEORIGIN` and
`Cross-Origin-Opener-Policy: same-origin`; HTML also gets the Content-Security-Policy, and HTTPS
responses outside Development get HSTS. The server sends no CORS headers: client, API and health
share one origin. Rate limits are fixed one-minute windows (table above); a rejection is a 429
**TAE8502** with `Retry-After`.

## Logging and metrics

Log categories: `ToyArtEngine.Server` (hosting, dev proxy, Vite), `ToyArtEngine.Auth`,
`ToyArtEngine.Storage`, `ToyArtEngine.Assets`, `ToyArtEngine.Realtime` (connections, handshake,
limits) and `ToyArtEngine.Rooms` (Rooms, validation). Access Tokens and Resume Tokens are never
logged. Logs are JSON console lines outside Development
(`Logging:Json` overrides) and never contain secrets.

`ToyArtMetrics` owns the meter **`ToyArtEngine`** (`ToyArtMetrics.MeterName`). Instrument names are
API:

| Instrument                          | Kind           | Tags                                                                              |
| ----------------------------------- | -------------- | --------------------------------------------------------------------------------- |
| `toyart.accounts.created`           | counter        | `kind`: `guest`, `registered`                                                     |
| `toyart.auth.signins`               | counter        | `provider`; `result`: `success`, `failure`, `locked`                              |
| `toyart.auth.refreshes`             | counter        | `result`: `rotated`, `rejected`, `reused`                                         |
| `toyart.uploads.bytes`              | counter        |                                                                                   |
| `toyart.uploads.rejected`           | counter        | `code`                                                                            |
| `toyart.documents.saved`            | counter        | `mode`: `files`, `database`                                                       |
| `toyart.storage.migration.duration` | histogram (ms) |                                                                                   |
| `toyart.realtime.connections`       | up-down        |                                                                                   |
| `toyart.realtime.messages`          | counter        | `direction`: `in`, `out`; `type`: the message name                                |
| `toyart.realtime.bytes`             | counter        | `direction`, `type`                                                               |
| `toyart.realtime.rejected`          | counter        | `reason`: `tooLarge`, `malformed`, `notOwner`, `rateLimited`, `componentTooLarge` |
| `toyart.realtime.corrections`       | counter        | `reason`: `speed`, `teleport`, `outOfBounds`                                      |
| `toyart.rooms.open`                 | up-down        |                                                                                   |
| `toyart.room.tick.duration`         | histogram (ms) |                                                                                   |
| `toyart.room.tick.late`             | counter        | schedule resets after a Room fell 5 periods behind                                |

**OpenTelemetry** is the Game's choice: the engine references no OpenTelemetry package. A Game adds
its own exporter packages and registers the meter, for example
`builder.Services.AddOpenTelemetry().WithMetrics(m => m.AddMeter(ToyArtMetrics.MeterName))`; logs
flow through the standard `ILogger` pipeline.

## Walk-through: the M06 Demo with curl

Start the DevHost (`deno task dev`, or `dotnet run --project server/hosts/ToyArtEngine.DevHost`);
it listens on `http://localhost:5080` and hosts the Project `sandbox`. In Development every Account
may edit the Project. The examples use a cookie jar for the refresh cookie and `jq` to read the
access token.

```sh
BASE=http://localhost:5080
curl -s $BASE/readyz

# 1. Sign in as a guest; the refresh cookie lands in the jar.
TOKEN=$(curl -s -c jar.txt -X POST $BASE/api/auth/guest \
  -H 'Content-Type: application/json' -d '{}' | jq -r .accessToken)

# 2. Keep this guest: upgrade to a registered Account (same id, same settings).
TOKEN=$(curl -s -b jar.txt -c jar.txt -X POST $BASE/api/auth/upgrade \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"username":"toy-maker","password":"wind-up-key-42"}' | jq -r .accessToken)

# 3. Upload a texture (raw body; the server sniffs and validates it).
curl -s -X POST $BASE/api/projects/sandbox/assets \
  -H "Authorization: Bearer $TOKEN" -H 'X-ToyArt-File-Name: wood-crate.png' \
  -H 'Content-Type: application/octet-stream' --data-binary @wood-crate.png
# → 201 {"id":"texture.wood-crate","kind":"texture",...}; in files mode the file and its
#   sidecar appear under apps/sandbox/content/source/uploads/

# 4. Refresh (rotates the cookie) and sign out.
curl -s -b jar.txt -c jar.txt -X POST $BASE/api/auth/refresh -H 'X-ToyArt-Csrf: 1'
curl -s -b jar.txt -c jar.txt -X POST $BASE/api/auth/logout -H 'X-ToyArt-Csrf: 1'
```

Then run the published single binary (one executable plus the `e_sqlite3` native library beside
it, the built sandbox embedded):

```sh
deno task --cwd apps/sandbox build
dotnet publish server/hosts/ToyArtEngine.DevHost -c Release -r linux-x64 -o publish
cd publish   # the binary reads appsettings.json from its working directory (Urls, Project id, paths)
TOYART__AUTH__SIGNINGKEY=$(openssl rand -base64 32) ./ToyArtEngine.DevHost
# open http://localhost:5080 and play the sandbox; /healthz and /readyz answer 200
```

Without a signing key the binary stops at startup with **TAE8501**. Windows Native AOT publish
needs the Visual Studio C++ workload, so CI publishes `win-x64`, `linux-x64` and `linux-arm64` on
native runners and smoke-tests each binary.

## Modules

Each module is a feature folder with its own namespace (`ToyArtEngine.Server.<Module>`).

| Folder           | Responsibility                                                                                       |
| ---------------- | ---------------------------------------------------------------------------------------------------- |
| `Hosting/`       | `AddToyArtEngine`/`MapToyArtEngine`, the builder, problem answers, JSON context.                     |
| `Configuration/` | `ToyArtOptions`, validation, signing key resolution.                                                 |
| `Client/`        | Embedded and directory client files, caching (immutable `assets/`, `no-cache` + ETag), SPA fallback. |
| `Dev/`           | Development only: the HTTP and WebSocket proxy to Vite and the Vite child process.                   |
| `Security/`      | Security headers and rate limits.                                                                    |
| `Health/`        | `/healthz`, `/readyz` and readiness checks.                                                          |
| `Diagnostics/`   | Error codes, `ToyArtException`, log categories, metrics.                                             |
| `Storage/`       | SQLite connections, embedded `Migrations/NNNN_<slug>.sql`, hand-written repositories (the only SQL). |
| `Auth/`          | Sign-in providers, password hashing and policy, access and refresh tokens, login throttle, policies. |
| `Accounts/`      | Account, settings and admin endpoints; `IAccountDirectory`.                                          |
| `Projects/`      | Project documents and revisions over files mode and database mode.                                   |
| `Assets/`        | Uploads, upload validation, the blob store, content-folder writes.                                   |
| `Documents/`     | Canonical JSON and MessagePack in C#, byte-identical to `@toyart/assets`.                            |
| `Generation/`    | Seeds and deterministic randomness for Critical Generators (the registry arrives with M12).          |
| `World/`         | Chunk Keys.                                                                                          |
| `Realtime/`      | `/ws`: origin policy, connections, handshake, Resume Tokens, rate limit, codec choice, shutdown.     |
| `Rooms/`         | Room manager, Rooms and their tick loops, the Entity store, delta Snapshots, sanity checks.          |

Later modules: Game Worlds and Rule Handlers (M10), the Critical Generator registry (M12).
