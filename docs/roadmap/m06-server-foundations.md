# M06 Server Foundations

**Status:** done (CI green on PR #10; the open issues are listed under [Open issues](#open-issues)) · **Depends on:** [M05](m05-ui-layer.md) · **Features:** 30 · [Roadmap](README.md)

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

From the [M06 runtime API contract](../architecture/m06-runtime-api.md), confirmed against the
merged code and tests at integration (deviations are Implementation notes in the contract).
Deferred parts follow contract §18.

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

## Verification record

Local runs on the integration branch, 2026-11-30 (Windows 11, Deno 2.9.5, .NET SDK 11.0.100,
Playwright headless shell), after all six streams were merged and the review findings were fixed:

| Command                                          | Result                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `deno task format`, `fmt:check`, `lint`, `check` | clean                                                                                                                                                                                                                                                                                                                                                                                      |
| `deno task test`                                 | 2827 passed, 0 failed, 34 ignored (the allocation gates, run by `test:alloc`), 2 min 17 s                                                                                                                                                                                                                                                                                                  |
| `deno task test:alloc`                           | 33 passed in each of four runs                                                                                                                                                                                                                                                                                                                                                             |
| `deno task codegen:check`, `assets:check`        | clean (protocol, 56 JSON Schemas, engine catalog; sandbox 15 Assets, demo 18); `assets:generate --check` clean                                                                                                                                                                                                                                                                             |
| `deno task build`, `deno task check:bundle`      | pass; eager chunks sandbox 328.4 kB (+4.4 kB since M05) and demo 318.5 kB (+4.3 kB) (budget 8 kB, cap 12 kB)                                                                                                                                                                                                                                                                               |
| `TOYART_E2E=1 deno task e2e`                     | 16 passed (9 steps), 1 ignored (WebGPU), 6 min 48 s; the new `server` shard alone: 1 passed in 15 s, 16 s with its DevHost start (`dotnet run`, Vite in-process)                                                                                                                                                                                                                           |
| `TOYART_E2E=1 deno task verify`                  | passes (the TypeScript side above, `dotnet format --verify-no-changes`, a build with 0 warnings, 409 C# tests in about 5 s)                                                                                                                                                                                                                                                                |
| `dotnet pack -c Release -o artifacts/packages`   | passes (Protocol, Server, Client and Templates packages)                                                                                                                                                                                                                                                                                                                                   |
| Server walk-through                              | the README's curl steps against a Development DevHost on a temp content copy: guest 201, upgrade 200, PNG upload 201 with `source/uploads/wood-crate.png` and its sidecar, refresh 200, logout 204                                                                                                                                                                                         |
| Browser check                                    | `deno task dev` (DevHost on 5080, Vite started by it): the sandbox renders, a guest signs in from the Account screen, a reload restores the session with `settingsSource` "account" applied before the first Frame, CSP/nosniff/Referrer-Policy present; `deno task dev:demo`: title screen and play; no console errors in either                                                          |
| Adversarial review                               | five lenses (security, storage and concurrency, hosting/AOT/CI, TypeScript client, contract and test validity): 10 findings, 6 confirmed and fixed with tests (oversized chunked bodies answered 500 on real Kestrel, a delete racing a same-bytes upload, a files-mode delete race, keepalive settings uploads waiting for a refresh, the template and published-binary run instructions) |
| Not run locally                                  | Native AOT publish and `server:smoke` (this machine has no Visual Studio C++ tools); they run in the CI `aot` matrix                                                                                                                                                                                                                                                                       |

CI (PR #10, all 18 checks green): the longest job took 4m20s (E2E `ui`). The new jobs: Native AOT
publish and smoke on native runners, win-x64 2m4s, linux-x64 1m10s and linux-arm64 1m35s, each
refusing to start in Production without a signing key and then answering `/healthz`, `/readyz` and
the embedded `index.html` (QA-11, SRV-22); the `server` e2e shard 1m43s.

## Open issues

- The Vite HMR client connects through the DevHost origin in `server.e2e.ts`; contract risk §17.5
  (HMR on 5173 instead of the page origin) did not show up locally, but nothing pins a client port.
- On Linux the e2e stops `dotnet run` with SIGTERM; if CI shows a leftover DevHost process, run the
  built dll directly.

## Risks / open questions

Resolved by the contract and its ADRs:

- Naming: `AddToyArt`/`MapToyArt` and `GET /api/health` were renamed to
  `AddToyArtEngine`/`MapToyArtEngine` and `/healthz` + `/readyz` (contract §0, no shim).
- AOT-safe token signing: hand-written `tae1` HMAC-SHA256 access tokens
  ([ADR 0057](../adr/0057-hmac-access-tokens-and-rotating-refresh-cookies.md)).
- Dev proxy: a small hand-written HTTP and WebSocket proxy instead of YARP
  ([ADR 0058](../adr/0058-hand-written-dev-proxy-that-starts-vite.md)).
- `Microsoft.Data.Sqlite` under Native AOT on linux-arm64: published on a native arm64 runner with
  `e_sqlite3` beside the binary and smoke-tested in CI
  ([ADR 0059](../adr/0059-native-aot-deployment-embedded-client-and-sqlite-beside.md)).

## Related ADRs

[0009](../adr/0009-csharp-native-aot-backend.md), [0011](../adr/0011-sqlite-with-handwritten-repositories.md),
[0021](../adr/0021-server-always-present-and-csharp-rule-handlers.md), [0003](../adr/0003-deno-frontend-toolchain.md),
[0056](../adr/0056-accounts-players-and-connections-are-separate.md), [0057](../adr/0057-hmac-access-tokens-and-rotating-refresh-cookies.md),
[0058](../adr/0058-hand-written-dev-proxy-that-starts-vite.md), [0059](../adr/0059-native-aot-deployment-embedded-client-and-sqlite-beside.md),
[0060](../adr/0060-project-content-files-in-development-revisions-in-production.md)
