# M17 Distribution and Operations

**Status:** done · **Depends on:** [M09](m09-protocol-and-rooms.md) · **Features:** 12 · [Roadmap](README.md)

## Delivered

A tag `vX.Y.Z` or `vX.Y.Z-<pre>` starts `.github/workflows/release.yml`. It checks the tag against
`VersionPrefix` and `CHANGELOG.md`, then builds, tests and packs the five lockstep packages once and
smoke-tests them from the local folder. Next it pushes them to the GitHub Packages staging feed,
installs them from that feed into a clean folder and smoke-tests again. Stable versions also go to
nuget.org, and every release gets a GitHub release with its changelog section. On pull requests
that touch the release path the same workflow runs as a dry run.

The TS engine now knows its version (`ENGINE_VERSION`, stamped with the package version at pack
time). A client whose version differs from the server's is refused at handshake and sees the
version Screen with both versions.

A Game server now has the following operations:

- HTTPS through standard Kestrel configuration, or forwarded headers from configured proxies.
- LAN URLs in the log.
- An admin API (status, Prometheus metrics, Rooms, kick, broadcast as Server Notices that show as
  toasts, backups, Project export and import, audit). It sits behind the admin role or an Admin
  API Key, can be limited to a separate local port, and can be disabled.
- An audit log of admin actions, role changes and Project saves.
- Scheduled backups (every 6 h, keep 7) that restore into a fresh server with `RestoreFrom`.
- Project Archives that move content between servers through the normal stores.

The base template ships a multi-stage `Dockerfile`: a Native AOT binary on a chiseled base, data on
`/data`, non-root. The CI job `template-docker` builds it for a fresh Game, checks its size and
`/healthz`, and keeps an Account across a container replacement.

Guides live in [docs/deploy/](../deploy/README.md), upgrade pages in
[docs/upgrading/](../upgrading/README.md). The binding contract with every deviation is
[m17-runtime-api.md](../architecture/m17-runtime-api.md); its exit criteria map to tests in §17.1,
and ADRs 0110–0115 record the decisions.

## Goal

Ship the engine and run Games in production: all five NuGet packages (`ToyArtEngine.Server`, `.Protocol`, `.Client`, `.Templates` and `.Testing`, ADR 0107) released in lockstep from a tagged
CI pipeline, a version check at handshake, Docker images, HTTPS, backups, admin tooling and guides for
deploying and upgrading.

## Why now

Before 1.0 the release path must be routine, not a one-off. It depends only on the protocol package and
handshake (M09), so it can run in parallel with M10-M16; doing it before the release candidate gives
several pre-release versions to practice on.

## Scope

| Area       | Feature IDs                            | Notes                                                                                                                               |
| ---------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Packages   | DIST-04, DIST-07, DIST-08, DIST-11     | `ToyArtEngine.Protocol`, one SemVer from `Directory.Build.props`, tag-triggered release with changelog, upgrade notes + migrations  |
| Deployment | SRV-23, SRV-26, DIST-13                | Docker image (AOT binary, minimal base, SQLite + assets on a volume), Kestrel HTTPS or forwarded headers, guides (VPS, Docker, LAN) |
| Operations | SRV-18, SRV-24, SRV-33, SEC-14, SEC-16 | Admin API + metrics, scheduled backups (every 6 h, keep 7), Project export/import, admin protection, audit log                      |

## Deliverables

- `.github/workflows/release.yml` (tag `vX.Y.Z` -> build, test, pack, publish, GitHub release).
- `server/Dockerfile` (or per-Game Dockerfile in the templates) and `docs/deploy/` guides.
- `CHANGELOG.md` and `docs/upgrading/` (one page per release with breaking changes).

## Exit criteria

- Pushing a pre-release tag publishes `ToyArtEngine.Server`, `.Client`, `.Protocol` and `.Templates` with the
  same version to a staging feed; installing them in a clean folder passes the QA-15 template smoke test.
- A client built with version A connecting to a server with version B gets a clear upgrade error at handshake.
- The Docker image of the template Game is <= 100 MB, passes `/healthz` in CI and keeps its data on a volume
  across container restarts.
- A backup taken by the scheduler restores into a fresh server with identical Accounts, Projects and Game
  World state (integration test).
- A Project exported from one server and imported into another opens identically in the editor.
- Admin endpoints require the `admin` role, can bind to a separate port, and every admin action and Project
  save appears in the audit log.
- Each deployment guide is followed once on a clean machine or VM and the result is recorded in the guide.

## Demo

Tag `v0.9.0-preview.1`, watch CI publish packages, deploy the side-scroller starter with Docker behind a
reverse proxy with HTTPS, take and restore a backup.

## Feature status

From the [M17 runtime API contract](../architecture/m17-runtime-api.md), confirmed against the
code and tests on the milestone branch (deviations are Implementation notes in the contract).
Deferred parts follow contract §19.

| Feature | Status                                                                                                                                                                                                                                                                                                                                            |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DIST-04 | Implemented (`ToyArtEngine.Protocol` with an explicit package id, checked with the other four by `tools/release/check_packages.ts` in CI and the release workflow)                                                                                                                                                                                |
| DIST-07 | Implemented (one `VersionPrefix`; `ENGINE_VERSION` stamped at pack time; the handshake refuses another engine version with TAE8978/TAE8123; `EngineVersionHandshakeTests.cs`, `realtime_client_test.ts`, `connection_screens_test.ts`, `rooms.e2e.ts`)                                                                                            |
| DIST-08 | Implemented (`release.yml`: tag check, build, test, pack, local smoke, staging feed, smoke from the feed, nuget.org for stable, GitHub release; `tools/release/*_test.ts`). The PR dry run passes in CI. The first tag, `v0.1.0-preview.1`, published to the staging feed (see the Verification record); nuget.org waits for the first stable tag |
| DIST-11 | Implemented (`CHANGELOG.md`, `docs/upgrading/`, `release:check` with TAE9712/TAE9713; data migrations run by themselves); codemods deferred until the first incompatible API change                                                                                                                                                               |
| SRV-23  | Implemented (base-template `Dockerfile` and `.dockerignore`; CI `template-docker`: size limit, `/healthz`, `/readyz`, an Account survives a container replacement on the volume)                                                                                                                                                                  |
| SRV-26  | Implemented (`UseKestrelHttpsConfiguration`, `ToyArt:Hosting` forwarded headers with `KnownProxies`/`KnownNetworks`, optional HTTPS redirect; `ForwardedHeadersTests.cs`, `HttpsEndpointTests.cs`, the HTTPS run of `server:smoke`)                                                                                                               |
| DIST-13 | Implemented ([docs/deploy/](../deploy/README.md): single binary, Docker, LAN, backups, operations; LAN URLs in the log, `LanUrlLoggerTests.cs`); see the Verification record for which guides were followed                                                                                                                                       |
| SRV-18  | Implemented (`/api/admin` status, Prometheus metrics, Rooms, kick, broadcast as Server Notices with `GameRoom.onNotice` and toasts; `AdminRoomsTests.cs`, `AdminOpenWorldRoomsTests.cs`, `MetricsTextTests.cs`, `game_room_test.ts`)                                                                                                              |
| SRV-24  | Implemented (`VACUUM INTO` snapshots with shared blobs, every 6 h keep 7, `RestoreFrom` into a fresh server; `BackupRestoreTests.cs`, `BackupServiceTests.cs`, `BackupRestoreGuardTests.cs`)                                                                                                                                                      |
| SRV-33  | Implemented (Project Archives, merge or replace, validated before writing; `ProjectArchiveTests.cs`, `ProjectArchiveValidationTests.cs`, `ProjectArchiveImportGuardTests.cs`, the `editor-server` e2e case)                                                                                                                                       |
| SEC-14  | Implemented (admin role or Admin API Key, `Admin:Enabled`, `Admin:Port` by local port, unknown-looking 404s; `AdminProtectionTests.cs`, `AdminPortTests.cs`)                                                                                                                                                                                      |
| SEC-16  | Implemented (`audit_log`, migration 0007, `GET /api/admin/audit`, 90-day pruning; `AuditLogTests.cs`)                                                                                                                                                                                                                                             |

## Verification record

On the milestone branch, 2026-12-07, on Windows 11:

- `TOYART_E2E=1 deno task verify` passed: every TS check, the unit, template and allocation tests,
  all 34 e2e files and 1,595 C# tests.
- `dotnet pack -c Release -o artifacts/packages` passed, and `deno task template:smoke --mode run`
  passed for `toyart-game`, `toyart-sidescroller`, `toyart-topdown` and `toyart-openworld`.
- With the Visual Studio C++ Build Tools installed: the full `deno task template:smoke`, Native AOT
  publish of the generated Game included, passed, and the DevHost's win-x64 Native AOT binary
  passed `server:smoke`, its HTTPS and admin port run included.
- CI passed on the pull request, including the release dry run (pack, local smoke and the packed
  files check), the Native AOT jobs on three platforms (publish and `server:smoke` with its HTTPS
  run), `template-aot` and `template-docker` (image size, `/healthz`, an Account kept across a
  container replacement).
- The sandbox through the DevHost and the demo on its dev server ran with no console errors.
- The LAN guide was followed on this machine in Development (the `LAN URL` line, health checks on
  the LAN address); the result and what was not tried are in [lan.md](../deploy/lan.md#tested).

The first release, after the merge: the tag `v0.1.0-preview.1` on 2026-12-07 (release pull request
#34) ran `release.yml` green from end to end. It checked the tag and the changelog section, built,
tested and packed the five packages, passed the template smoke test from the packed files, pushed
them to the GitHub Packages staging feed, installed the template and the packages from that feed
into a clean folder and passed the template smoke test again, and created the GitHub pre-release
with the five `.nupkg` files; nuget.org was skipped, as for every pre-release. That covers the
first exit criterion.

## Open issues

- nuget.org has not received a version yet. It is set up for Trusted Publishing (ADR 0116): a
  policy for `ToyArtEngine.*` trusts `release.yml` in the `release` environment, so no API key is
  stored; the first stable tag is its first real use.
- The single-binary (VPS) and Docker guides have not been followed on a clean VM, nor the LAN
  guide with a second device; the Docker steps are covered by `template-docker` in CI. The Prometheus scrape config in `operations.md` has not
  been run against a real Prometheus.
- Production over plain-HTTP LAN drops the `Secure` refresh cookie, so a reload signs Players out
  (documented in `lan.md`; HTTPS is the fix).
- Codemods for API changes (DIST-11) wait for the first incompatible change.
- Two e2e cases flaked once in CI and passed on rerun: the stems bar timing in `music` and "reduce
  motion was on at the first Frame" in `server`.

## Dependencies

M09 (handshake for the version check, protocol package contents), M07 (template and package pipeline),
M06 (AOT binaries, SQLite).

## Risks / open questions

- Reserve the `ToyArtEngine.*` package ID prefix on NuGet early; decide on package signing.
- Release secrets (NuGet API key) live only in CI secrets (SEC-10).
- Pre-1.0 SemVer policy: breaking changes allowed in minor versions, always with an upgrade page.

## Related ADRs

[0014](../adr/0014-nuget-only-distribution.md), [0009](../adr/0009-csharp-native-aot-backend.md),
[0011](../adr/0011-sqlite-with-handwritten-repositories.md)
