# ToyArtEngine.Server

ASP.NET Core class library that turns a web app into a ToyArtEngine Game server. One origin serves
the built client, the HTTP API and the health endpoints; state lives in one SQLite file plus a
content-addressed blob folder. The library is Native AOT compatible (`IsAotCompatible=true`):
source-generated JSON, the configuration binder source generator, the Request Delegate Generator,
no reflection and no runtime code generation. The binding contracts are
[m06-runtime-api.md](../../../docs/architecture/m06-runtime-api.md), for the realtime endpoint
and Rooms [m09-runtime-api.md](../../../docs/architecture/m09-runtime-api.md), and for Game
protocols, Rule Handlers, ownership, Interest Management, persistence and shutdown
[m10-runtime-api.md](../../../docs/architecture/m10-runtime-api.md), and for hosting, the admin API,
the audit log, backups and Project Archives
[m17-runtime-api.md](../../../docs/architecture/m17-runtime-api.md); the reasons are in ADRs
[0056](../../../docs/adr/0056-accounts-players-and-connections-are-separate.md)–[0060](../../../docs/adr/0060-project-content-files-in-development-revisions-in-production.md)
and [0068](../../../docs/adr/0068-typed-messagepack-codec-and-a-protocol-lock.md)–[0076](../../../docs/adr/0076-interest-management-by-chunk-rings.md).
The Game-side guide is [docs/game-protocol.md](../../../docs/game-protocol.md); running a server for
Players is covered by the [deployment guides](../../../docs/deploy/README.md).

```csharp
var builder = WebApplication.CreateSlimBuilder(args);
builder.AddToyArtEngine(options => options.MaxPlayersPerRoom = 16)
    .UseEmbeddedClient(typeof(Program).Assembly)
    .AddGameProtocol(GameProtocol.Instance) // the Game's generated protocol (M10)
    .AddGameActionHandler<CollectMarbleRequest, CollectMarbleResult, CollectMarbleHandler>(GameProtocol.CollectMarble);

var app = builder.Build();
app.MapToyArtEngine(); // migrations, middleware, startup validation, /healthz, /readyz, /api/..., /ws
app.MapGet("/api/game/hello", () => "hi").RequireAuthorization(ToyArtPolicies.Player);
app.Run();
```

`AddToyArtEngine` works on `WebApplication.CreateSlimBuilder` and may be called once (a second call
throws `InvalidOperationException`). `MapToyArtEngine` runs the database migrations synchronously,
adds the middleware and maps every engine endpoint; call it after `Build()` and before the Game's
own endpoints.

## Public API

| Type or member                                       | Purpose                                                                                                                                                                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ToyArtEngineHostingExtensions.AddToyArtEngine`      | Binds and validates `ToyArtOptions`, registers storage, auth, Projects, Assets, health, rate limits, compression.                                                                                             |
| `ToyArtEngineHostingExtensions.MapToyArtEngine`      | Runs migrations, adds the pipeline (below) and maps the engine endpoints.                                                                                                                                     |
| `ToyArtEngineBuilder`                                | Returned by `AddToyArtEngine`: `Services`, `Configuration`, `Environment` and the methods below.                                                                                                              |
| `ToyArtEngineBuilder.UseEmbeddedClient`              | Serves the client from embedded resources whose names start with a prefix (default `toyart-client/`).                                                                                                         |
| `ToyArtEngineBuilder.AddAuthProvider<T>`             | Adds a sign-in method (`IAuthProvider`); same as registering it in DI.                                                                                                                                        |
| `ToyArtEngineBuilder.AddReadinessCheck<T>`           | Adds a `/readyz` check (`IReadinessCheck`); same as registering it in DI.                                                                                                                                     |
| `ToyArtOptions` and its sub-options                  | The `ToyArt` configuration section (keys below), including `RealtimeOptions` and `RealtimeValidationOptions`.                                                                                                 |
| `Realtime.RealtimeEndpoints.Path`                    | `"/ws"`: the realtime endpoint (WebSocket, `toyart-msgpack` or `toyart-json`).                                                                                                                                |
| `Auth.IAuthProvider`, `AuthProviderRequest/Result`   | A way to sign in; built in: `password`. `IAccountLinks` finds or creates the Account of an external identity.                                                                                                 |
| `Auth.IBreachedPasswordCheck`                        | Optional breached-password list; none is registered by default.                                                                                                                                               |
| `Auth.ToyArtPolicies`                                | Policy names for `RequireAuthorization`: `Player`, `ProjectViewer`, `ProjectEditor`, `Admin`.                                                                                                                 |
| `Accounts.IAccountDirectory`, `AccountInfo`          | Read-only Account lookup for Game code.                                                                                                                                                                       |
| `Health.IReadinessCheck`                             | A condition `/readyz` waits for.                                                                                                                                                                              |
| `Hosting.ToyArtProblem`, `ToyArtProblemItem`         | The `application/problem+json` body of every error answer.                                                                                                                                                    |
| `Diagnostics.ToyArtMetrics`                          | The engine's metric instruments (meter `ToyArtEngine`), a DI singleton.                                                                                                                                       |
| `Security.ToyArtSecurityDefaults`                    | `ContentSecurityPolicy`: the default CSP of served HTML.                                                                                                                                                      |
| `EngineVersion.Current`                              | Engine version string without build metadata.                                                                                                                                                                 |
| `Gameplay.ToyArtGameplayExtensions`                  | `AddGameProtocol`, `AddGameActionHandler`, `AddEntityMessageHandler`, `AddDataTable`, `AddItemCatalog`, `AddRoomHooks` (M10).                                                                                 |
| `Gameplay.IGameActionHandler<TRequest, TResult>`     | A Rule Handler; answers a `GameActionOutcome<TResult>` (a result or a `GameError`).                                                                                                                           |
| `Gameplay.GameActionContext`, `GameActionOptions`    | What a handler sees (Room, Player, Tick, `Aborted`) and the engine checks per action (cooldown, rate, placement).                                                                                             |
| `Gameplay.IGameRoom`, `IRoomPlayer`, `IRoomEntities` | The Room as a handler sees it: Players, Networked Entities, events, Level change.                                                                                                                             |
| `Gameplay.IEditLayers`, `EditOperation`              | Edit Layer ops of the Room's Game World (`Place`, `Remove`, `Modify`).                                                                                                                                        |
| `Gameplay.IInventory`, `IItemCatalog`, `IPlayerData` | Server-owned inventories, the item rules, Game data in the Player save.                                                                                                                                       |
| `Gameplay.IEntityMessageHandler<T>`                  | Checks an Entity message before it reaches the Owner (`Deliver`, `Drop`, `Consumed`).                                                                                                                         |
| `Gameplay.IRoomHooks`, `IGameTables`                 | Join, leave and Level start hooks; registered data tables by descriptor.                                                                                                                                      |
| `Gameplay.IGameProtocol` and the descriptor types    | `PayloadCodec<T>`, `GameActionDescriptor`, `GameEventDescriptor`, `EntityMessageDescriptor`, `DataTableDescriptor`, `ServerComponentDescriptor`, `GameErrorDef`: what the generated `GameProtocol.g.cs` uses. |
| `Gameplay.EngineActions`                             | The built-in actions and events (`ChangeLevel`, `SaveNow`, `InventoryMove`, `InventoryDiscard`, `Saved`, `InventoryChanged`).                                                                                 |

Every JSON DTO is registered in `ToyArtJsonContext` (source-generated). Repositories, stores and
validators are `internal`; only `Storage/` touches SQL, always with parameters.

### Extension points

| Extension             | How                                                                                                                        |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Services              | `builder.Services.Add…` as usual, after `AddToyArtEngine`.                                                                 |
| HTTP endpoints        | `app.MapGet("/api/game/…", …).RequireAuthorization(ToyArtPolicies.Player)`; the `/api/game/` prefix is reserved for Games. |
| Sign-in methods       | `IAuthProvider` through `AddAuthProvider<T>()` or DI.                                                                      |
| Readiness             | `IReadinessCheck` through `AddReadinessCheck<T>()` or DI.                                                                  |
| Game protocol         | `AddGameProtocol(GameProtocol.Instance)`: the Game's generated `IGameProtocol` (tags 10000 and up).                        |
| Rule Handlers         | `AddGameActionHandler<TReq, TRes, THandler>(descriptor, options => ...)`: one handler per Game Action.                     |
| Entity message checks | `AddEntityMessageHandler<T, THandler>(descriptor)`: drop, consume or deliver an Entity message.                            |
| Data tables           | `AddDataTable(GameProtocol.ItemsTable)`: loaded and validated at startup from the Project content.                         |
| Items                 | `AddItemCatalog<TCatalog>()`: replaces the default `IItemCatalog` (which items exist, their stack size).                   |
| Room lifecycle        | `AddRoomHooks<THooks>()`: `IRoomHooks` for join, leave and Level start (any number).                                       |
| Critical Generators   | `AddCriticalGenerator<T>()`: an `ICriticalGenerator` (TAE8942 on a duplicate); inject `ICriticalDataProvider` to read.     |

Every endpoint declares a policy: `AllowAnonymous()` or one of `ToyArtPolicies.*`. A test fails on
an engine endpoint without one.

Handler, catalog and hooks types are DI singletons unless the Game registers the type itself first
(`builder.Services.AddScoped<THandler>()` gives one instance per Room). `MapToyArtEngine` validates
the Game registrations and stops startup with one **TAE8925** listing every problem: two handlers
for one tag, a handler for a tag no registered protocol defines, a Game protocol tag below 10000,
two protocols sharing a tag, a registered data table that is missing or does not parse. How to
write handlers (the Room thread rules, errors, tables, inventory) is in
[docs/game-protocol.md](../../../docs/game-protocol.md).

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
| `Realtime:*`                              | see below                     | The realtime endpoint, Rooms, ownership, Interest Management, Game Actions, Level changes.  |
| `Persistence:*`, `Inventory:*`            | see below                     | Game World persistence and shutdown; inventories (M10).                                     |
| `MaxPlayersPerRoom`, `MaxPlayersPerWorld` | `8`, `64`                     | Unchanged since M00; used from M09.                                                         |
| `TickRateHz`, `ChunkSizeMeters`           | `20`, `64`                    | Room tick rate (at most 240) and Chunk edge in whole metres; sent in `Welcome`.             |
| `Hosting:ForwardedHeaders`                | null                          | Apply `X-Forwarded-For`/`-Proto`; null = `ASPNETCORE_FORWARDEDHEADERS_ENABLED`.             |
| `Hosting:KnownProxies`, `KnownNetworks`   | `[]`, `[]`                    | Proxy addresses and CIDR networks trusted for forwarded headers, besides loopback.          |
| `Hosting:HttpsRedirect`                   | `false`                       | Redirect HTTP to HTTPS outside Development (never `/healthz`, `/readyz`, the Admin Port).   |
| `Hosting:LogLanUrls`                      | `true`                        | Log `LAN URL: …` lines when an address binds all interfaces.                                |
| `Admin:Enabled`                           | `true`                        | Map the `/api/admin` routes (`false`: they answer 404).                                     |
| `Admin:Port`                              | none                          | Serve admin routes only on connections to this local port.                                  |
| `Admin:ApiKeys`                           | `[]`                          | Admin API Keys: `{ Name, Key }`, name `[a-z0-9-]{1,40}`, key at least 32 characters.        |
| `Admin:MaxImportBytes`                    | `1073741824` (1 GiB)          | Largest Project Archive an import accepts (at least 1 MiB).                                 |
| `Backups:Enabled`                         | on outside Development        | Run the backup scheduler.                                                                   |
| `Backups:Directory`                       | `toyart-backups`              | Backup folder, relative to the content root.                                                |
| `Backups:Interval`, `Backups:Keep`        | `06:00:00`, `7`               | Time between scheduled backups (at least 1 min); complete backups kept (at least 1).        |
| `Backups:RestoreFrom`                     | none                          | A backup folder restored at start when the database file does not exist.                    |
| `Audit:RetentionDays`                     | `90`                          | Days an audit entry is kept; `0` keeps entries forever.                                     |

### Realtime (`ToyArt:Realtime`)

| Key                           | Default        | Meaning                                                                                  |
| ----------------------------- | -------------- | ---------------------------------------------------------------------------------------- |
| `Mode`                        | `Rooms`        | `Rooms` or `SinglePlayer` (every Player gets a private one-Player Room; no listing/join) |
| `MaxRooms`                    | `100`          | Open Rooms per process (**TAE8910** beyond)                                              |
| `MaxConnections`              | `1000`         | Open realtime connections (`Refused serverFull` beyond)                                  |
| `EmptyRoomTimeout`            | `00:01:00`     | A Room with no Players (connected or in grace) closes after this                         |
| `ResumeGrace`                 | `00:01:00`     | A dropped Player keeps its seat and Entities this long (Resume Tokens)                   |
| `HelloTimeout`                | `00:00:05`     | No `Hello` within this: `Refused helloTimeout` (**TAE8903**)                             |
| `HeartbeatInterval`           | `00:00:05`     | Ping interval sent to clients in `Welcome` (at least 100 ms)                             |
| `Timeout`                     | `00:00:15`     | Silence before either side closes (at least 1 s)                                         |
| `MaxMessageBytes`             | `65536`        | Largest client message; larger closes with 1009 (**TAE8904**); at least 1024             |
| `MaxMessageDepth`             | `12`           | Nesting limit, envelope included (2 to 256); deeper is **TAE8905**                       |
| `MaxMessagesPerSecond`        | `120`          | Per connection, burst twice that; 2 s over the limit disconnects (**TAE8913**)           |
| `MaxComponentBytes`           | `4096`         | Largest opaque Component blob (1 to 4096, the schema's cap); larger: **TAE8912**         |
| `AllowedOrigins`              | `[]`           | Extra browser origins for `/ws` (`http(s)://host[:port]`, case-insensitive)              |
| `AllowJsonDebug`              | null           | `toyart-json` allowed; null = Development only (**TAE8915** otherwise)                   |
| `SlowConsumerTimeout`         | `00:00:05`     | Snapshots skipped this long disconnect the connection (**TAE8914**)                      |
| `Validation:MaxSpeed`         | `50`           | m/s before the tolerance                                                                 |
| `Validation:SpeedTolerance`   | `1.25`         | Factor on `MaxSpeed`                                                                     |
| `Validation:SpeedSlack`       | `0.5`          | Metres added per update                                                                  |
| `Validation:TeleportDistance` | `10`           | Metres in one update that count as a teleport                                            |
| `Validation:ClientTeleports`  | `Allow`        | `Allow` (teleport-flagged updates accepted, rate-limited) or `Deny`                      |
| `Validation:TeleportCooldown` | `00:00:01`     | Minimum time between accepted teleports of one Entity                                    |
| `Validation:MaxAltitude`      | `2000000`      | Metres; a larger absolute height is corrected as `outOfBounds`                           |
| `InterestRadius`              | `2`            | Chunks (Chebyshev) around a Player Character whose Entities it receives (1 to 64)        |
| `FarUpdateInterval`           | `2`            | Entities at distance 2 or more update every Nth Tick (1 to 1000)                         |
| `Interest:Enabled`            | `true`         | `false`: every Entity to every member (M09 behaviour)                                    |
| `MaxOwnershipDistance`        | `4`            | Metres between the requester's Player Character and the Entity (**TAE8928** beyond)      |
| `OwnershipCooldown`           | `00:00:00.250` | Minimum time between owner changes of one Entity (**TAE8929**)                           |
| `HeldIdleTimeout`             | `00:00:30`     | A held Entity without owned state this long is released (`idle`)                         |
| `LevelReadyTimeout`           | `00:00:30`     | Ready check of a Level change; then the ready members start (**TAE8941**)                |
| `LevelChange`                 | `Host`         | Who may call `ChangeLevel`: `Host`, `AnyPlayer` or `ServerOnly` (**TAE8932**)            |
| `GameActionTimeout`           | `00:00:10`     | A Rule Handler not done by then answers **TAE8922**                                      |
| `MaxPendingActionsPerPlayer`  | `8`            | Unanswered Game Actions per Player (1 to 1024; **TAE8924** beyond)                       |

### Persistence (`ToyArt:Persistence`) and inventories (`ToyArt:Inventory`)

| Key                              | Default    | Meaning                                                                                    |
| -------------------------------- | ---------- | ------------------------------------------------------------------------------------------ |
| `Persistence:Scope`              | `Level`    | `Level`: a Room's Game World id is its Level key; `None`: nothing is persisted             |
| `Persistence:FlushInterval`      | `00:00:10` | How often a Room writes its changed records (at least 1 s); the worst-case loss on a crash |
| `Persistence:ShutdownTimeout`    | `00:00:10` | Budget of the graceful shutdown; the host's `ShutdownTimeout` is raised to this plus 5 s   |
| `Persistence:MaxEditOpsPerChunk` | `4096`     | Edit ops per Chunk of a Game World (**TAE8940** beyond)                                    |
| `Inventory:Slots`                | `24`       | Slots per Player inventory (1 to 1024)                                                     |
| `Inventory:DefaultMaxStack`      | `99`       | Stack size of the default item catalog                                                     |
| `Gameplay:PickupTolerance`       | `1.5`      | Metres added to a collectible's `collectRadiusM` for `PickUp` (M16)                        |
| `Gameplay:DialogueRange`         | `4`        | Metres from the speaker within which `ChooseDialogue` is accepted (M16)                    |
| `Gameplay:BuildRange`            | `8`        | Metres from the Player Character for Player builds and edits; 0 turns the check off (M16)  |

`MaxPlayersPerRoom` is the seat count of a Room in `Rooms` mode. Every problem of this section is
part of the one **TAE8503** at startup (non-positive numbers and spans, an unknown `Mode` or
`ClientTeleports`, origins that are not `http(s)://host[:port]`).

A missing signing key in Development or Testing generates a random key per process and logs a
warning (access tokens do not survive a restart; refresh cookies do). Generate a key with
`openssl rand -base64 32`. Keys and passwords are never logged.

## Pipeline

`MapToyArtEngine` builds this order: migrations (a failure stops startup with **TAE8701**, a
database newer than the server with **TAE8702**; before them a restore when
`Backups:RestoreFrom` is set), forwarded headers when enabled, the HTTPS redirect when
`Hosting:HttpsRedirect` is set (outside Development), the exception handler (500 **TAE8504**), security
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

The codes TAE8501–TAE8978 are listed in [docs/errors.md](../../../docs/errors.md).

### HTTPS, forwarded headers and LAN URLs (M17)

- **HTTPS** is standard Kestrel configuration (`AddToyArtEngine` calls
  `UseKestrelHttpsConfiguration`, so it works under Native AOT):
  `Kestrel:Endpoints:Https:Url=https://+:443` with `Certificate:Path` and `KeyPath` (PEM) or `Path`
  and `Password` (PFX). Kestrel endpoints replace `Urls`, so list every listener. The engine has no
  certificate options of its own.
- **Forwarded headers** (`X-Forwarded-For`, `X-Forwarded-Proto`, one hop) apply when
  `Hosting:ForwardedHeaders` is true, or when it is null and `ASPNETCORE_FORWARDEDHEADERS_ENABLED`
  is true. Either way they are trusted **only from loopback plus `Hosting:KnownProxies` and
  `Hosting:KnownNetworks`**; ASP.NET's default for that variable (trust every proxy) does not
  apply. With both lists empty the server logs one warning at start ("forwarded headers are
  trusted only from loopback; …"). `X-Forwarded-Host` is never applied. A forwarded `https` makes
  refresh cookies `Secure` and HSTS apply.
- **LAN URLs**: after start, for every address that binds all interfaces (`0.0.0.0`, `[::]`, `+`,
  `*`), one information line `LAN URL: http://192.168.1.20:5000` per up, non-loopback,
  non-link-local IPv4 address of the machine. Off with `Hosting:LogLanUrls = false` and in the
  `Testing` environment.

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
| `GET /api/worlds/{worldId}/chunks`                           | `ProjectEditor`      | every generated, edited or loaded Chunk of an Open World with state, revision, versions   |
| `POST /api/worlds/{worldId}/upgrade`                         | `ProjectEditor`      | `{ chunks: [{ x, z }] \| null }` → `{ upgraded, failed, errors }`; unknown id 404 TAE8950 |
| `GET /api/admin/status`, `metrics`, `rooms[/{roomId}]`       | `Admin`              | status, Prometheus text, the Room list and one Room with its Players                      |
| `POST /api/admin/rooms/{roomId}/players/{playerId}/kick`     | `Admin`              | `{ reason? }` → 204; the connection closes with **TAE8514**                               |
| `POST /api/admin/broadcast`                                  | `Admin`              | `{ text, roomId? }` → `{ delivered }`: a Server Notice                                    |
| `GET`, `POST /api/admin/backups`                             | `Admin`              | the backup list / take one now (201; 409 **TAE8516**)                                     |
| `GET /api/admin/projects/{projectId}/export`                 | `Admin`              | the Project Archive (`application/zip`)                                                   |
| `POST /api/admin/projects/{projectId}/import?mode=`          | `Admin`              | zip body → import counts; 422 **TAE8519**, 413 **TAE8520**                                |
| `GET /api/admin/audit?limit=&before=&action=`                | `Admin`              | `{ entries, next }`, newest first                                                         |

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
changed only by its Tick: it drains its inbox, expires grace windows, runs ownership, Game Action
and persistence work, and sends every member a delta Snapshot of the Entities relevant to it
(Interest Management by Chunk rings, ADR 0076) against what that member was last sent (full after
a join or resume). On join the Room creates the Player Character record and places it at the
Player's saved position, else at a Spawn Point of the Level document (round robin), else leaves it
for the Owner's first owned update (code Levels). Owned updates for Entities the sender does not own are dropped and logged (**TAE8906**);
implausible ones (speed, teleport distance, altitude) get a `Correction` with the last accepted
state (**TAE8907**). Component blobs are stored opaque; only Components a Game declares as
server-visible are decoded, and only when a Rule Handler reads them.

**Guest seats** (M20, protocol v5, ADR 0102): a connection's primary Player seats Local Players 1–3
in its Room with `AddLocalPlayer`. Each guest seat is a Player of its own (seat key
`accountId#slot`, display name "Name (P2)", its own Player Character placed like the primary's) that
shares the connection, Account and lifetime; it counts against `MaxPlayersPerRoom` (single-player
Rooms hold 4), never hosts, has no Resume Token and no Save (session inventory only; `SaveNow`
writes nothing). A full Room answers `LocalPlayerRefused full` (**TAE8964**, info), no Room
`notInRoom`, a Level change still loading or waiting for the primary `busy`; a repeated request
for a held slot is answered with its seat again (or `busy` while it is being placed); a bad slot or
a fifth Player closes the connection (**TAE8965**). `GameAction`, `EntityMessage`, `RequestOwnership`, `ReleaseOwnership` and
`OwnedUpdate` name their Player (`playerId`, 0 = the primary); another connection's Player id closes
with **TAE8905**. The connection gets one Snapshot, with interest around all its Characters and none
of its own Players' Entities. Guest seats go when the primary leaves, is replaced or expires, on
`RemoveLocalPlayer` and on a Level change (the client seats them again after `LevelStart`); a
resume keeps them and lists them in `Welcome.localPlayers`.

Project documents are stored in the Game's content folder in **files mode** (the Development
default: the server writes canonical JSON that `deno task assets:check` accepts, so edits land in
git) and as SQLite revisions over the shipped content in **database mode** (the default otherwise).
Uploads (PNG, JPEG, WebP, KTX2, GLB, self-contained glTF) are sniffed by magic bytes and checked for
size, image dimensions and glTF structure before anything is stored; in files mode they are also
written to `content/source/uploads/` with an Asset Sidecar.

## The Level on the server, ownership and interest (M10)

The server reads the Room's Level document (and the Prefabs it uses) through the Project content:
the Project store first, then the served client's `content/assets.manifest.json`. From it the Room
takes the Spawn Points and every Entity with `networked`, which becomes a server Entity with a Net
Id bound by Stable ID. A key that is no readable document (a code Level) behaves as in M09; a
document that fails to parse is treated the same and warns once (**TAE8918**).

- **Ownership.** `RequestOwnership` and `ReleaseOwnership` are applied in inbox order; the first
  valid request in a Tick wins (refusals **TAE8926**–**TAE8930**). Delegated Entities that no
  Player holds go to the connected member with the lowest reported RTT and are reassigned in the
  Tick their Delegate leaves or drops (ADR 0074).
- **Entity messages.** Routed to the Owner's connection in Room order, after an optional
  `IEntityMessageHandler<T>`; undeliverable ones are dropped (**TAE8931**, debug).
- **Interest.** A `ChunkIndex` maps Chunk Keys to Net Ids; each member receives the Entities within
  `InterestRadius` Chunks of its Player Character plus what it owns, far ones every
  `FarUpdateInterval` Ticks.
- **Level changes.** `ChangeLevel` (or `IGameRoom.ChangeLevelAsync`) loads the next Level and Game
  World off the Room thread, sends `LevelChange`, waits for `LevelReady` from every member (or
  `LevelReadyTimeout`) and starts each ready member with `LevelStart` and its spawn.

## Game Actions and Rule Handlers (M10)

A `GameAction` is decoded as an engine envelope on the connection task, then posted to the Player's
Room as a command (outside a Room it is answered at once: **TAE8919**, `engine.errors.notInRoom`).
On the Room thread the Room checks the tag, the pending limit, cooldown, rate and the placed Player
Character, decodes the payload with the generated codec and calls the handler. While a Room ticks,
`SynchronizationContext.Current` is the Room's context, so `await` inside a handler continues on
the Room thread in a later Tick; `ConfigureAwait(false)` leaves it and is a programming error (in
Development the Room APIs throw, **TAE8923**). A handler not done after `GameActionTimeout`
answers **TAE8922**, a thrown exception **TAE8923**. Every failure carries a code, a String Table
key and parameters (`GameError`); the client localizes it (ADR 0073).

Inventories, Player data and Edit Layers are changed only on the Room thread and persisted by the
writer below; handlers never touch SQLite themselves. The Game guide, with examples, is
[docs/game-protocol.md](../../../docs/game-protocol.md).

## Gameplay Kit on the server (M16)

The built-in actions `PickUp`, `ChooseDialogue`, `BuildPlace`, `BuildRemove` and `Defeat` run
their checks in a fixed order and answer the first failure (**TAE8966** to **TAE8974**). They read
collectibles, dialogues and World Transformations from the Project content, never from the client.
`IGameRoom.Flags` and `IRoomPlayer.Flags` hold int32 Flags (world Flags in `world_flags` with the
Game World, Player Flags in the Player's Game data as `flag.<name>`); clients get them in full on
join and as deltas at the end of a Tick (`FlagsChanged`). `IGameRoom.Transformations.Start` sets a
transformation's Flag and tells every member. Level `spawner` entries run on the server with the
same schedule as the client (`schemas/fixtures/spawn-schedule.json`) and spawn transient Entities
(`IRoomEntities.Spawn`). `AddBuildable` and `AddBuildRules` price Build Mode, Kit Piece and terrain
edits. Contract: [m16-runtime-api.md §18](../../../docs/architecture/m16-runtime-api.md); guide:
[gameplay-kit.md](../../../docs/gameplay-kit.md).

Games test their Rule Handlers with `RoomFixture` from the separate package
`ToyArtEngine.Testing` ([its README](../ToyArtEngine.Testing/README.md),
[game-testing.md](../../../docs/game-testing.md)), which runs this server's Room in-process.

## Critical Generators (M12)

`Generation/Critical/` hosts Critical Generators: `ICriticalGenerator` (name, Generator Version,
doc, data tag, `CriticalParamSpec` list, `Generate(CriticalGenerationContext)`), registered with
`AddCriticalGenerator<T>()`; the built-ins `terrain@1`, `layout@1`, `placements@1` and `walkable@1` come with
`AddToyArtEngine`. `ICriticalDataProvider.GetAsync` runs a Level Recipe's critical steps for one
Chunk on `ToyArt:Generation:Workers` background tasks, cached in `critical_data`; the Room loads the
Level's Critical Data before its first Tick, sends `CriticalData` after `RoomJoined`, places Players
at its `spawnPoint` objects (feet 5 cm above, the capsule centre half `Generation:SpawnCharacterHeight`,
default 1 m, higher) and regenerates on a Live Preview (`CriticalParams`, Project editors only,
`LiveDebounce` 300 ms). Rule Handlers read it through `context.Critical`. Generators use integer
and Q16.16 math only (`Fixed16`, `IntNoise`, `IntGeometry`), and `CriticalGoldenSet` checks their
Golden Hashes. The wire limits of `CriticalData` are checked where the data is made: more than 16
critical steps or a step id longer than 32 characters is TAE8944, a Generator name must be camelCase
of at most 64 characters, and a Game error code longer than 16 characters travels as TAE8946 with
the Game's code in the message. `GET /api/critical-generators` lists the catalog. Guide:
[docs/critical-generators.md](../../../docs/critical-generators.md).

`walkable@1` (M16, data tag 203) turns the earlier terrain, layout and placement outputs of a
Recipe into Walkable Data: a grid per Chunk (`cellSizeMm`, default 500 mm, 128 cells per side)
whose cells are 1 where the layout cell is walkable, the slope to each neighbour is at most
`maxSlopeDeg` (an integer tangent table) and no proxy grown by `agentRadiusMm` stands within
`clearanceMm` of the ground. Clients find paths over it; Rule Handlers ask
`context.Critical.TryGetWalkable(x, z, out walkable)`.

## Open Worlds (M13)

A Level with `settings.openWorld` (`LevelInfo.OpenWorld`) is hosted by one shared **Open World
Room** (`RoomInfo.openWorld`, seat limit `MaxPlayersPerWorld`, 64; join, quick join and create all
land there; Level changes refused with TAE8958). Guide:
[docs/open-worlds.md](../../../docs/open-worlds.md).

- **Chunk slots** (`OpenWorld/Internal/`): Loading → Active ⇄ Idle → evicted after
  `OpenWorld:ChunkEvictAfter`. A slot loads its Edit Layer and persistent Entities on a background
  task (`IWorldStore.LoadChunkAsync`) and its Critical Data through the generation service with the
  world's pinned Generator Versions; both arrive as Room commands, so the Room thread never touches
  SQLite or generates. A failed load is TAE8959.
- **Chunk requests** (`ChunkRequest`, `ChunkRelease`): checked per want against the bounds
  (TAE8956), the member's server-known Chunk (low-detail radius + `RequestSlack`, TAE8962) and
  `MaxQueuedRequests` (TAE8963); served `now` first, then nearest, at most
  `MaxChunkRepliesPerTick` per member: `full` → `CriticalData` (unless the known revision is
  current) and `ChunkEdits` plus a subscription, `low` → a 17 × 17 `ChunkSummary`.
- **Edits** (`EditKitPiece` 112, `EditTerrain` 113, and `IEditLayers.Terrain`, `PlaceKitPiece`,
  `RemoveKitPiece` for Rule Handlers): permission `OpenWorld:EditPermission` (TAE8951), quota
  `EditsPerSecond` per Account (TAE8952), every touched Chunk Active (TAE8953), validation
  (TAE8954); ops go to the Chunk's subscribers in the same Tick. Every `CompactEvery` ops the layer
  is folded and the writer replaces the Chunk's rows in one transaction (TAE8957 on failure);
  resync answers ops after the client's seq or the whole compacted layer.
- **Generator pins** (`world_generator_pins`, `chunk_generator_pins`): the registry keys
  Generators by (name, version); Open Worlds keep the versions of their first generation (TAE8955
  when one is no longer registered). `IOpenWorlds` lists running Open Worlds, their Chunks and
  upgrades Chunks to the Recipe's current versions (TAE8960 per failed Chunk).
- **Bandwidth** (`Realtime:Bandwidth`): Snapshots are sent nearest first within a 16 KB/s token
  bucket per member, Entities 3 or more Chunks away every `DistantUpdateInterval` (4) Ticks. Chunk
  replies have their own bucket per member (`OpenWorld:ChunkBytesPerSecond`, 128 KiB/s).

| `ToyArt:OpenWorld` key   | Default    | Meaning                                                               |
| ------------------------ | ---------- | --------------------------------------------------------------------- |
| `ChunkEvictAfter`        | `00:02:00` | Idle time before a Chunk slot is evicted (at least 1 s)               |
| `ActivationRadius`       | `1`        | Chunks around each Player Character kept Active (0..4)                |
| `RequestSlack`           | `1`        | Chunks allowed beyond the low-detail radius (0..4)                    |
| `MaxQueuedRequests`      | `32`       | Queued Chunk wants per connection (1..1024)                           |
| `ChunkBytesPerSecond`    | `131072`   | Chunk reply bytes per member and second, own bucket (16384..16777216) |
| `MaxChunkRepliesPerTick` | `4`        | Chunk replies per member per Tick (1..64)                             |
| `CompactEvery`           | `256`      | New ops per Chunk between compactions (at least 16)                   |
| `EditPermission`         | `Players`  | `Players`, `Editors` (Project editors) or `None`                      |
| `EditsPerSecond`         | `10`       | Edits per Account per second, burst equal to the rate (0 = unlimited) |
| `MaxBrushRadius`         | `32`       | Largest terrain brush radius in m (0.25..32)                          |

Invalid values stop the server with TAE8961. HTTP (policy `ProjectEditor`):
`GET /api/worlds/{worldId}/chunks` and `POST /api/worlds/{worldId}/upgrade`; an unknown or
non-Open-World id is 404 TAE8950. Metrics: `toyart.openworld.chunks`, `.chunk_loads`, `.evictions`,
`.requests`, `.edits`, `.compactions`, `toyart.realtime.bandwidth.deferred`,
`toyart.realtime.bytes_sent`; log category `ToyArtEngine.OpenWorld`.

## Persistence, Saves and graceful shutdown (M10)

A Room's Game World id is its Level key (`Persistence:Scope = Level`). When a Room opens or changes
Level, its Game World (Edit Layer ops and persisted Entity states) is loaded before the first Tick,
off the Room thread; a Player save is loaded on the connection task before the join reaches the
Room. The Room marks changed records dirty and, every `FlushInterval`, hands an immutable batch to
the `PersistenceWriter` hosted service (a bounded channel of 1024 batches), which commits each
batch in one transaction. A failed batch is logged (**TAE8937**) and retried once; the Room keeps
the records dirty until the commit is confirmed. A load failure (**TAE8938**) runs that Room
without persistence, so nothing is overwritten. Player saves are also written when a Player leaves
or its grace window ends, and on `SaveNow` (ADR 0075).

On `ApplicationStopping`:

1. New `/ws` upgrades and `Hello`s are refused (`Refused shuttingDown`, **TAE8917**); HTTP keeps
   serving until the host stops.
2. Every Room writes a final batch of its dirty records plus every member's Player save, sends
   `Disconnect serverShutdown` to its members and stops ticking.
3. The writer drains every queued batch.
4. Connections close (1001).

Steps 2–4 run within `Persistence:ShutdownTimeout` (10 s); whatever is not written by then is
listed in a **TAE8939** warning. Clients reconnect and, after the restart, rejoin at their saved
positions.

### Tables

Migration `0002_persistence.sql` adds three tables (repositories `WorldEntityRepository`,
`EditOpRepository`, `PlayerSaveRepository`; only `Storage/` touches SQL):

| Table            | Key                                     | Holds                                                                                                                     |
| ---------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `world_entities` | `world_id`, `stable_id`                 | State of `persist: true` Networked Entities: Prefab, Chunk, Chunk-local position, rotation, Component blobs               |
| `edit_ops`       | `world_id`, `chunk_x`, `chunk_z`, `seq` | The Edit Layer: `place`, `remove`, `modify` (`terrain`, `kitPiece` reserved), Stable ID, Prefab, transform, blobs, author |
| `player_saves`   | `account_id`, `world_id`                | Level, Chunk and position, rotation, inventory and Game data (`IPlayerData`) of one Account in one Game World             |

Component blobs are stored by Component name as MessagePack arrays of `[name, bytes]`. Removing an
Account removes its Player saves; Edit ops keep their content with the author cleared.

Migration `0004_open_world.sql` (M13) adds `edit_chunks` (per Chunk: last seq, `compacted_through`,
op count, critical revision), `world_generator_pins` (world, step → Generator and version) and
`chunk_generator_pins` (world, Chunk, step → version). `terrain` and `kitPiece` ops store their
payload in `components` as `["$terrain", bytes]` / `["$kitPiece", bytes]` (names starting with `$`
are reserved for the engine).

## Admin API, audit log, backups and Project Archives (M17)

The guide with `curl` examples is [docs/deploy/operations.md](../../../docs/deploy/operations.md);
backups and restore are in [docs/deploy/backups.md](../../../docs/deploy/backups.md). Decisions:
ADRs [0112](../../../docs/adr/0112-admin-surface-roles-keys-a-local-port-and-an-audit-log.md),
[0113](../../../docs/adr/0113-backups-are-database-snapshots-plus-shared-blob-copies.md) and
[0115](../../../docs/adr/0115-project-archives-move-content-between-servers.md).

- **Access.** Every `/api/admin/*` route (the M06 role and membership routes included) needs the
  `Admin` policy: an Account with the `admin` role, or an **Admin API Key** in the header
  `X-ToyArt-Admin-Key` (`Admin:ApiKeys`; compared by SHA-256 in constant time; the principal is
  named `key:<Name>`). The key handler runs only on `/api/admin/`; a key that matches nothing is 401
  **TAE8511** and counts against a per-IP window of `RateLimits:AuthPerIpPerMinute` (then 429
  **TAE8502**). A request with a valid key and a bearer token uses the key. Answers carry
  `Cache-Control: no-store`; invalid input is 422 **TAE8512**, an unknown Room or Player 404
  **TAE8513**.
- **Admin Port.** With `Admin:Port` set, admin routes match only connections to that local port; on
  any other port they answer 404 **TAE8505** before authentication, as if they did not exist. Any
  other path or method under `/api/admin` also answers 404 **TAE8505** (never 405), so a wrong method
  does not reveal a route. The HTTPS redirect leaves the Admin Port alone. When no listening address
  has that port, **TAE8510** is logged after start.
- **Status and Rooms.** `status` answers the engine and protocol version, environment, Project id,
  start time, uptime, connections, Rooms, Players, database size and the newest backup. Room state is
  read on each Room's thread with a 2 s limit; a Room that does not answer is listed with
  `responding: false`. A kick closes the Player's connection with `Disconnect{ kicked, "TAE8514" }`
  (guest seats included); the Player cannot resume.
- **Server Notices.** `broadcast` sends `ServerNotice{ text }` (protocol tag 44, 1–512 characters)
  to every Welcomed connection, or to the connections with a seat in one Room.
- **Audit log** (`audit_log` table, migration `0007`). One entry per admin action and content change
  (`account.roles.set`, `account.roles.bootstrap`, `project.member.set`, `project.member.remove`,
  `project.document.save`, `project.document.delete`, `project.asset.upload`,
  `project.asset.delete`, `project.export`, `project.import`, `room.kick`, `broadcast`,
  `backup.create`; the names are API), with actor, target, canonical JSON details and the client IP
  after forwarded headers. Refused requests and conflicting saves write none; a failed write is
  logged and never fails the operation. Pruned at start and every 24 h after
  `Audit:RetentionDays`.
- **Backups.** `BackupService` takes one backup at a time: `VACUUM INTO` a snapshot, copies every
  blob the snapshot's Asset records name into the shared, content-addressed `blobs/` of
  `Backups:Directory` (hash checked; a named blob that is missing fails the backup), writes
  `backup.json` last, then prunes to `Backups:Keep` and deletes blobs no kept backup names (none
  while a backup folder's `backup.json` cannot be read). The scheduler runs every `Backups:Interval`,
  the first one an interval after start. Failures, an uncreatable backup folder included, log
  **TAE8515** and delete the partial folder; the schedule continues.
- **Restore.** `Backups:RestoreFrom` restores a backup folder at start, before migrations, only when
  the database file does not exist (otherwise warning **TAE8518**, nothing restored). The snapshot
  and every blob from `<RestoreFrom>/../blobs/` are checked against the manifest; any problem, or a
  leftover `-wal`/`-shm` file next to the database path, stops startup with **TAE8517** and removes
  the copied database. Migrations then bring an older backup
  forward. The log line is `restored backup <name> (<n> blobs)`.
- **Project Archives.** `export` streams `<projectId>-<yyyyMMdd-HHmmss>.toyart.zip`:
  `toyart-project.json` (format version 1), `documents/<assetId>.json` (canonical text of the current
  Revision), `assets.json` and `blobs/<sha256>`. `import?mode=merge|replace` validates the whole
  archive first (entry names, hashes, Asset IDs, canonical documents, the upload checks on every
  Asset's blob, at most 100,000 entries, 64 MiB for each index file and 4 × `Admin:MaxImportBytes`
  unpacked, unique upload file names in files mode; **TAE8519** with the entry as `path`, also for
  damaged entry data, **TAE8520** over `Admin:MaxImportBytes`), then saves through the normal document store and blob store: unchanged
  documents make no Revision, `replace` also deletes what the archive lacks, and the author is the
  importing admin (null for a key).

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

| Instrument                          | Kind           | Tags                                                                                          |
| ----------------------------------- | -------------- | --------------------------------------------------------------------------------------------- |
| `toyart.accounts.created`           | counter        | `kind`: `guest`, `registered`                                                                 |
| `toyart.auth.signins`               | counter        | `provider`; `result`: `success`, `failure`, `locked`                                          |
| `toyart.auth.refreshes`             | counter        | `result`: `rotated`, `rejected`, `reused`                                                     |
| `toyart.uploads.bytes`              | counter        |                                                                                               |
| `toyart.uploads.rejected`           | counter        | `code`                                                                                        |
| `toyart.documents.saved`            | counter        | `mode`: `files`, `database`                                                                   |
| `toyart.storage.migration.duration` | histogram (ms) |                                                                                               |
| `toyart.realtime.connections`       | up-down        |                                                                                               |
| `toyart.realtime.messages`          | counter        | `direction`: `in`, `out`; `type`: the message name                                            |
| `toyart.realtime.bytes`             | counter        | `direction`, `type`                                                                           |
| `toyart.realtime.rejected`          | counter        | `reason`: `tooLarge`, `malformed`, `notOwner`, `rateLimited`, `componentTooLarge`             |
| `toyart.realtime.corrections`       | counter        | `reason`: `speed`, `teleport`, `outOfBounds`                                                  |
| `toyart.rooms.open`                 | up-down        |                                                                                               |
| `toyart.room.tick.duration`         | histogram (ms) |                                                                                               |
| `toyart.room.tick.phase.duration`   | histogram (ms) | `phase`: `messages`, `actions`, `simulation`, `interest`, `snapshots`, `persistence`, `other` |
| `toyart.room.tick.late`             | counter        | schedule resets after a Room fell 5 periods behind                                            |
| `toyart.gameplay.actions`           | counter        | `action`; `outcome`                                                                           |
| `toyart.gameplay.action.duration`   | histogram (ms) | from request to result                                                                        |
| `toyart.realtime.ownership`         | counter        | `outcome`                                                                                     |
| `toyart.realtime.delegations`       | counter        | Delegated Entities assigned to a Player                                                       |
| `toyart.realtime.entity_messages`   | counter        | `outcome`                                                                                     |
| `toyart.realtime.interest.relevant` | histogram      | relevant Entities per member and Tick                                                         |
| `toyart.persistence.flush.duration` | histogram (ms) | one committed batch                                                                           |
| `toyart.persistence.batches`        | counter        | committed batches                                                                             |
| `toyart.persistence.failures`       | counter        | failed batch writes                                                                           |
| `toyart.rooms.active`               | gauge          | `kind`: `room`, `openWorld`                                                                   |
| `toyart.players.online`             | gauge          | Players with a live connection, guest seats included                                          |
| `toyart.connections.open`           | gauge          | open realtime connections                                                                     |
| `toyart.backups`                    | counter        | `result`: `success`, `failure`; `trigger`: `scheduled`, `admin`                               |
| `toyart.backup.duration`            | histogram (ms) | one backup                                                                                    |
| `toyart.audit.entries`              | counter        | `action`                                                                                      |

**Prometheus**: `GET /api/admin/metrics` (an admin route, so a scraper uses an Admin API Key) renders
every instrument of the meter, and the runtime meter `System.Runtime`, in the text format 0.0.4:
dots become `_`, a unit suffix (`_ms`, `_bytes`, `_seconds`) and `_total` on counters are added,
histograms are summaries with `_count` and `_sum`, and `toyart_build_info{version,protocol}` and
`toyart_uptime_seconds` are always present. Lines are sorted, so the output is stable.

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

| Folder           | Responsibility                                                                                                                                            |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Hosting/`       | `AddToyArtEngine`/`MapToyArtEngine`, the builder, problem answers, JSON context, forwarded headers, the HTTPS redirect, LAN URLs.                         |
| `Configuration/` | `ToyArtOptions`, validation, signing key resolution.                                                                                                      |
| `Client/`        | Embedded and directory client files, caching (immutable `assets/`, `no-cache` + ETag), SPA fallback.                                                      |
| `Dev/`           | Development only: the HTTP and WebSocket proxy to Vite and the Vite child process.                                                                        |
| `Security/`      | Security headers and rate limits.                                                                                                                         |
| `Health/`        | `/healthz`, `/readyz` and readiness checks.                                                                                                               |
| `Diagnostics/`   | Error codes, `ToyArtException`, log categories, metrics.                                                                                                  |
| `Storage/`       | SQLite connections, embedded `Migrations/NNNN_<slug>.sql`, hand-written repositories (the only SQL).                                                      |
| `Auth/`          | Sign-in providers, password hashing and policy, access and refresh tokens, login throttle, policies.                                                      |
| `Accounts/`      | Account, settings and admin endpoints; `IAccountDirectory`.                                                                                               |
| `Projects/`      | Project documents and revisions over files mode and database mode; Project Archive export and import (`Projects/Archive/`).                               |
| `Assets/`        | Uploads, upload validation, the blob store, content-folder writes.                                                                                        |
| `Documents/`     | Canonical JSON and MessagePack in C#, byte-identical to `@toyart/assets`.                                                                                 |
| `Generation/`    | Seeds and deterministic randomness, and Critical Generators with their registry and generation service (`Generation/Critical/`).                          |
| `Content/`       | The Project content as the server reads it (`ProjectContentReader`): document store, then the served client's Asset Manifest, then `Project:ContentRoot`. |
| `World/`         | Chunk Keys; the Level catalog (`LevelInfo`: Spawn Points and Networked Entities of a Level document).                                                     |
| `Gameplay/`      | Public Rule Handler API, Game protocol descriptors, registrations, inventory, Edit Layer and Room views.                                                  |
| `Persistence/`   | Game World and Player save stores, the persistence writer, graceful shutdown.                                                                             |
| `Realtime/`      | `/ws`: origin policy, connections, handshake, Resume Tokens, rate limit, codec choice, shutdown.                                                          |
| `Admin/`         | The admin route group, Admin API Keys, the Admin Port policy, status, Rooms, kick, broadcast, Prometheus metrics.                                         |
| `Audit/`         | The audit log service, its action names, the audit route and pruning (the SQL is in `Storage/`).                                                          |
| `Backups/`       | Backups, the scheduler, the backup store and prune, restore at start, the backup routes.                                                                  |
| `Rooms/`         | Room manager, Rooms and their tick loops, the Entity store, delta Snapshots, sanity checks, ownership, delegation, Interest Management, the Level flow.   |

Later modules: Open World hosting (M13), the Critical Generator registry (M12), the admin surface, audit log, backups and Project Archives (M17).
