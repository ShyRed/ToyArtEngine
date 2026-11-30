# M06 Server Foundations

**Status:** in progress · **Depends on:** [M05](m05-ui-layer.md) · **Features:** 30 · [Roadmap](README.md)

## Goal

The C# server becomes a real part of every Game: it serves the built client, proxies the Vite dev
server so one command starts everything, stores Accounts, Assets and Project content in SQLite and on
disk, and publishes as one Native AOT binary per platform.

## Why now

The server is always present ([ADR 0021](../adr/0021-server-always-present-and-csharp-rule-handlers.md)): the editor (M08) saves through it, multiplayer (M09) runs in it and
the game template (M07) is built around it. Accounts, storage and the security baseline are easiest to
get right before any gameplay traffic exists.

## Scope

| Area              | Feature IDs                                                    | Notes                                                                                                                                 |
| ----------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Hosting           | SRV-01, SRV-02, SRV-03, SRV-28, DEV-07, AST-15                 | `AddToyArtEngine`/`MapToyArtEngine`, static serving with content-hash caching, Vite proxy, DI extension points, one-command dev       |
| Accounts and auth | SRV-08, SRV-09, SEC-01, SEC-02, SEC-06, A11Y-11                | Guest + username/password (PBKDF2 >= 600,000 iterations), 15 min access + rotating refresh tokens, roles, per-Account settings        |
| Storage           | SRV-10, SRV-11, SRV-13, SRV-14, SRV-31, SEC-05, SEC-12         | SQLite (WAL) repositories, `0001_init.sql` migrations, content-addressed Assets, Project revisions, `content/` on disk in Development |
| Ops baseline      | SRV-19, SRV-20, SRV-21, SRV-22, SRV-30, SEC-04, SEC-09, SEC-10 | Logging/metrics, typed options (`TOYART__...`), rate limits, AOT binaries, `/healthz` + `/readyz`, security headers, secrets          |
| Tests             | QA-09, QA-10, QA-11                                            | Migration fixtures, in-process HTTP/WebSocket tests, AOT publish smoke test                                                           |

## Deliverables

- `ToyArtEngine.Server` modules: Hosting, Auth, Accounts, Storage (repositories + `Migrations/*.sql`),
  Assets, Projects, Health, Configuration.
- DevHost serving `apps/sandbox` (proxy in Development, embedded `dist/` in Release).
- Client-side login/guest flow and settings sync in `packages/net` (HTTP only; WebSockets come in M09).
- CI job publishing win-x64, linux-x64 and linux-arm64 AOT binaries.

## Exit criteria

- `deno task dev` (or `dotnet run` on the DevHost) starts server + Vite; the sandbox loads through the
  server URL with Vite HMR working through the proxy.
- QA-11: CI publishes the DevHost with Native AOT for all three RIDs with zero trim/AOT warnings, starts the
  linux-x64 binary and gets `200` from `/healthz` and from `/readyz` after migrations ran.
- QA-10 tests: guest login; register; login; refresh rotation (an old refresh token is rejected); logout
  revokes; lockout with backoff after repeated failed logins; PNG upload accepted, a renamed executable and a
  file over 50 MB rejected; a Project save with a stale revision returns `409`.
- QA-09: database fixtures from every earlier migration level upgrade cleanly.
- In Development, saving a Level through the Project API writes the JSON file into the Game's `content/`.
- Starting in Production without a signing key fails with a clear `TAE` message; served pages carry CSP,
  `X-Content-Type-Options` and `Referrer-Policy` headers.
- Accessibility settings saved in one browser apply before the first frame after logging in from another.

## Feature status

Draft from the [M06 runtime API contract](../architecture/m06-runtime-api.md); the integration
step confirms each row against the merged code and tests. Deferred parts follow contract §18.

| Feature | Status                                                                                                                                                                                                                                                                                         |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SRV-01  | Implemented (`builder.AddToyArtEngine(configure?)` returning `ToyArtEngineBuilder`, `app.MapToyArtEngine()`; slim builder, AOT clean; `AddToyArt`/`MapToyArt` and `/api/health` removed)                                                                                                       |
| SRV-02  | Implemented (embedded or folder client, Brotli/gzip, immutable `assets/`, `no-cache` + ETag/304, SPA fallback, unknown `/api` → TAE8505)                                                                                                                                                       |
| SRV-03  | Implemented (hand-written HTTP + WebSocket Dev Proxy to Vite, Development only, "Waiting for Vite" page TAE8507; ADR 0058)                                                                                                                                                                     |
| SRV-28  | Implemented (DI services, `/api/game/` endpoints, `IAuthProvider`, `IReadinessCheck`, `IAccountDirectory`, `ToyArtMetrics`); Rule Handler and Critical Generator interfaces M10/M12                                                                                                            |
| DEV-07  | Implemented (`deno task dev` runs the DevHost on 5080, which starts Vite on 5173 when nothing answers; HMR through the proxy; `dev:vite` for Vite alone)                                                                                                                                       |
| AST-15  | Partial: content-hashed `assets/` URLs with immutable caching; optional Cache Storage for repeat loads deferred to M18                                                                                                                                                                         |
| SRV-08  | Implemented (guest and username/password, PBKDF2-HMAC-SHA256 600,000 iterations, `tae1` HMAC access tokens 15 min, rotating refresh cookie 30 days; `IAuthProvider`); OAuth providers later                                                                                                    |
| SRV-09  | Partial: Account records, display name, roles, guest-to-registered upgrade keeping data, per-Account `settings` document; password change and reset, Account deletion and guest cleanup deferred to M17                                                                                        |
| SEC-01  | Implemented (signed short-lived access tokens in memory and the `Authorization` header only; refresh tokens hashed, rotated with reuse detection per Session, revoked on logout; CSRF header; ADR 0057)                                                                                        |
| SEC-02  | Implemented (minimum length 10, equals-username rule, optional `IBreachedPasswordCheck`, lockout after 5 failures from 30 s doubling to 15 min, same answer for unknown usernames)                                                                                                             |
| SEC-06  | Implemented (roles `player`, `editor`, `admin`; per-Project `editor`/`viewer` members; `ToyArtPolicies` on every endpoint, checked by a route-table test; Development editors)                                                                                                                 |
| A11Y-11 | Implemented (settings per device and per Account; the Account copy adopted before the first Frame within 1,500 ms; debounced upload and `pagehide` keepalive; S9 never bricks a Game)                                                                                                          |
| SRV-10  | Implemented (`Microsoft.Data.Sqlite`, WAL, `busy_timeout`, one connection per operation, hand-written repositories; ADR 0011)                                                                                                                                                                  |
| SRV-11  | Implemented (embedded `NNNN_<slug>.sql`, one transaction per migration, `schema_migrations`, hashes pinned, TAE8701/TAE8702)                                                                                                                                                                   |
| SRV-13  | Partial: upload, list, download and delete; SHA-256 content-addressed blobs, metadata in SQLite, Upload Validation; server-generated Asset Manifest and runtime loading of uploads deferred to M08; audio/MIDI to M14                                                                          |
| SRV-14  | Partial: Levels, Prefabs, Animation Graphs and `data.` documents with Revisions, optimistic concurrency (409 TAE8805) and history; Recipes (M11) and project-level Style Presets (M08) deferred (`data.` meanwhile)                                                                            |
| SRV-31  | Implemented (Files Mode writes canonical JSON into `content/` and uploads with Asset Sidecars into `content/source/uploads/`; Database Mode over the read-only shipped content; ADR 0060)                                                                                                      |
| SEC-05  | Implemented for textures and meshes (magic-byte sniffing, 50 MB, 8192 px, glTF structure and no external URIs, no SVG/HTML/executables, blobs outside the web root); audio and MIDI formats with M14                                                                                           |
| SEC-12  | Implemented (parameterized SQL in `Storage/` only, enforced by a source scan test)                                                                                                                                                                                                             |
| SRV-19  | Implemented (`ILogger` categories Server/Auth/Storage/Assets, JSON console outside Development, meter `ToyArtEngine` with account, auth, upload, document and migration instruments); tick, Player and generation instruments with M09/M12; OpenTelemetry export is the Game's choice (README) |
| SRV-20  | Implemented (`ToyArt` section, `TOYART__…` environment variables, source-generated binding, every problem in one TAE8503 at startup)                                                                                                                                                           |
| SRV-21  | Partial: HTTP rate limits per IP, per Account, for auth and for uploads (429 TAE8502 + `Retry-After`); WebSocket per-connection message limits deferred to M09                                                                                                                                 |
| SRV-22  | Implemented (CI publishes `win-x64`, `linux-x64`, `linux-arm64` on native runners with zero warnings; client embedded, `e_sqlite3` beside; ADR 0059)                                                                                                                                           |
| SRV-30  | Implemented (`/healthz`, `/readyz` with the `database` check and `IReadinessCheck`; no rate limit, `no-store`); Generator and Player checks with M12/M09                                                                                                                                       |
| SEC-04  | Partial: HTTP quotas per IP and Account, configurable; WebSocket message limits per connection deferred to M09                                                                                                                                                                                 |
| SEC-09  | Implemented (CSP on HTML, `nosniff`, `Referrer-Policy`, `X-Frame-Options`, COOP on every response; HSTS on HTTPS outside Development)                                                                                                                                                          |
| SEC-10  | Implemented (signing key from configuration or environment only; TAE8501 at startup outside Development/Testing; ephemeral key with a warning in Development)                                                                                                                                  |
| QA-09   | Implemented (`after-NNNN.sql` database fixtures upgraded by the migrator; document format fixtures enforced from the first `formatVersion` bump)                                                                                                                                               |
| QA-10   | Partial: in-process HTTP tests for auth, accounts, storage, uploads and projects; WebSocket, Room and Rule Handler tests come with M09/M10                                                                                                                                                     |
| QA-11   | Implemented (CI publishes the DevHost for three RIDs and smoke-tests each: `/healthz`, `/readyz`, embedded `index.html` with headers, guest sign-in, missing-key failure)                                                                                                                      |

## Demo

`deno task dev`, log in as a guest, upgrade to a registered Account, upload a texture through the API,
then run the published single binary and play the sandbox from it.

## Dependencies

M05 (client settings storage mirrored to Accounts). M04 (asset manifest, data asset formats).

## Risks / open questions

- Naming: the scaffold exposes `AddToyArt`/`MapToyArt` and `GET /api/health`; SRV-01/SRV-30 specify
  `AddToyArtEngine`/`MapToyArtEngine` and `/healthz` + `/readyz`. Rename here.
- AOT-safe token signing: hand-written HMAC tokens vs an AOT-compatible JWT library; record in an ADR.
- Dev proxy: YARP (check AOT compatibility) or a small hand-written proxy including WebSocket HMR.
- `Microsoft.Data.Sqlite` native bundle on linux-arm64 under Native AOT needs an early CI check.

## Related ADRs

[0009](../adr/0009-csharp-native-aot-backend.md), [0011](../adr/0011-sqlite-with-handwritten-repositories.md),
[0021](../adr/0021-server-always-present-and-csharp-rule-handlers.md), [0003](../adr/0003-deno-frontend-toolchain.md)
