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
