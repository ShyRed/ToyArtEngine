# 0114. A Docker image per Game: a multi-stage Dockerfile in the base template

- Status: Accepted
- Date: 2026-12-07

## Context

SRV-23 asks for a small Docker image: the Native AOT binary on a minimal base, with SQLite and
assets on a mounted volume. The M17 exit criterion sets a limit of 100 MB. The image runs a Game,
not the engine: the Game's server project, its Rule Handlers and its embedded client. Native AOT
on Linux needs clang and the Linux SDK. Many Game Developers work on Windows or macOS.

## Decision

- **The base template ships `Dockerfile` and `.dockerignore`.** The starters inherit them through
  overlay packing (ADR 0106). There is no engine image, because the DevHost is not a product.
- **A multi-stage build.**
  - The SDK stage uses one Ubuntu release. It installs clang and zlib, takes Deno from the
    official `denoland/deno:bin-<version>` image and runs
    `dotnet publish -c Release -r linux-<arch>`. Client Sync and the client build run inside that
    stage.
  - The runtime stage is the chiseled `runtime-deps` image of the same Ubuntu release, so glibc
    matches. It holds only the published folder.
- **Data on `/data`.** `TOYART__…` environment variables point the database, `DataRoot` and the
  backups to paths under the volume `/data`. The image runs as the non-root `app` user on port
  8080.
- **The `template-docker` CI job** builds the image of a freshly generated Game from the packed
  engine, then:
  - checks its size: at most 100,000,000 bytes;
  - probes `/healthz` and `/readyz`;
  - registers an Account, replaces the container and signs in again on the same volume.

## Consequences

Positive:

- `docker build .` works the same on every host OS and needs no local AOT toolchain.
- The image has no shell and no package manager, which keeps the attack surface small.

Negative:

- A build downloads the SDK image, Deno and the npm dependencies, so the first build is slow.
- Without a shell in the image, a `HEALTHCHECK` cannot run curl. Orchestrators probe `/healthz`
  over HTTP instead, as the guide shows.

## Alternatives considered

- **Copying a binary published on the host into a runtime image.** Faster, but the host needs a
  Linux AOT toolchain, and the host's glibc must match the image.
- **An Alpine (musl) runtime.** Smaller, but it needs a musl publish (`linux-musl-x64`) and a musl
  `e_sqlite3`, and the CI coverage of the AOT smoke test would split in two.
- **A `distroless` or `scratch` image.** The AOT binary still needs glibc. Chiseled `runtime-deps`
  is the maintained image that provides it.
