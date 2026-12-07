# M17 Distribution and Operations

**Status:** planned · **Depends on:** [M09](m09-protocol-and-rooms.md) · **Features:** 12 · [Roadmap](README.md)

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
