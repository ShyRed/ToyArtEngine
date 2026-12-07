# Deploying a Game with Docker

Every Game made from a ToyArtEngine template has a `Dockerfile` and a `.dockerignore` in its root
folder (ADR 0114). The image holds the Native AOT server with the client embedded, on a chiseled
Ubuntu base image (no shell, no package manager), runs as the non-root user `app` and keeps every
file the server writes in the volume `/data`. CI builds the base template's image on every pull
request and checks that it stays at or below 100,000,000 bytes.

The examples below use a Game called `ToyGame` (folder `ToyGame/`, binary `ToyGame.Server`);
replace the names with yours.

## What the image contains

| Stage   | Base image                                                     | What happens                                                                                                                             |
| ------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `deno`  | `denoland/deno:bin-2.9.5`                                      | Provides the `deno` binary only                                                                                                          |
| `build` | `mcr.microsoft.com/dotnet/sdk:11.0-resolute`                   | Installs clang, copies the Game, `dotnet publish -r linux-x64` (or `linux-arm64`): Client Sync, the client build and the Native AOT link |
| runtime | `mcr.microsoft.com/dotnet/runtime-deps:11.0-resolute-chiseled` | The published binary and its settings files, no debug symbols                                                                            |

The Ubuntu release is the `ARG UBUNTU` at the top of the `Dockerfile` (`resolute`, Ubuntu 26.04).
The image sets these variables; override any of them with `-e`:

| Variable                        | Value               | Meaning                                          |
| ------------------------------- | ------------------- | ------------------------------------------------ |
| `ASPNETCORE_URLS`, `URLS`       | `http://+:8080`     | The server listens on port 8080 in the container |
| `TOYART__STORAGE__DATABASEPATH` | `/data/toyart.db`   | The SQLite database                              |
| `TOYART__STORAGE__DATAROOT`     | `/data/toyart-data` | Uploaded Asset bytes                             |
| `TOYART__BACKUPS__DIRECTORY`    | `/data/backups`     | Scheduled backups (on by default in Production)  |

`URLS` is set besides `ASPNETCORE_URLS` because the template's `Server/appsettings.json` sets
`Urls` to `http://localhost:5000`, which would win over `ASPNETCORE_URLS`. To use another port,
set both (or `URLS` alone).

## Build

```sh
cd ToyGame
docker build -t toygame .
```

The build needs network access (NuGet packages, the npm packages of the client) and takes a few
minutes the first time. Build for the other architecture with
`docker buildx build --platform linux/arm64 -t toygame:arm64 .`; the `Dockerfile` picks the
matching runtime identifier from `TARGETARCH`.

If your Game references engine packages from a local folder (a `nuget.config` with a folder
source, as `dotnet new toyart-game --engine-source <folder>` writes), that folder must be inside
the Game folder, because only the Game folder is the build context.

## Run

The server refuses to start in Production without a signing key (TAE8501). Generate one once and
keep it secret; changing it signs everyone out.

```sh
openssl rand -base64 32          # prints the key
docker volume create toygame-data
docker run -d --name toygame -p 8080:8080 -v toygame-data:/data \
  -e TOYART__AUTH__SIGNINGKEY=<the key> \
  -e TOYART__AUTH__ADMINS__0=<your username> \
  --restart unless-stopped toygame
```

Open `http://localhost:8080`. `docker logs toygame` shows the server log.

## Behind a reverse proxy with `compose.yaml`

A reverse proxy terminates HTTPS and forwards to the Game on the compose network. Caddy gets
certificates by itself:

```yaml
# compose.yaml
services:
  game:
    build: .
    restart: unless-stopped
    environment:
      TOYART__AUTH__SIGNINGKEY: ${TOYART_SIGNING_KEY:?set TOYART_SIGNING_KEY}
      TOYART__HOSTING__FORWARDEDHEADERS: "true"
      # The compose network; forwarded headers are trusted only from there.
      TOYART__HOSTING__KNOWNNETWORKS__0: "172.16.0.0/12"
    volumes:
      - game-data:/data
  proxy:
    image: caddy:2
    restart: unless-stopped
    ports: ["80:80", "443:443"]
    command: caddy reverse-proxy --from game.example.com --to game:8080
    volumes:
      - caddy-data:/data
volumes:
  game-data:
  caddy-data:
```

```sh
TOYART_SIGNING_KEY=<the key> docker compose up -d --build
```

Docker assigns compose networks from `172.16.0.0/12` by default; if yours uses another range
(`docker network inspect <project>_default`), set `KNOWNNETWORKS__0` to it. That range covers every
Docker network on the host, so any container on any of them could send forwarded headers the server
trusts. To trust the proxy's network alone, give the compose network a fixed subnet and set
`TOYART__HOSTING__KNOWNNETWORKS__0` to the same subnet:

```yaml
# compose.yaml, at the top level
networks:
  default:
    ipam:
      config:
        - subnet: 172.30.0.0/24
```

Without forwarded headers the server sees every request as coming from the proxy: rate limits then
apply to all Players together, the audit log records the proxy's address instead of the Player's,
and turning on the HTTPS redirect makes every page redirect forever, because the server never
learns that the request already came in over HTTPS. Refresh cookies are marked `Secure` in
Production either way.

## Health probes

`/healthz` answers 200 while the process runs; `/readyz` answers 200 once the database is
migrated and open. The chiseled image has no shell or `curl`, so probe from outside: a compose
`healthcheck` cannot run a command inside it. Use the orchestrator's HTTP probe (Kubernetes
`httpGet` on port 8080) or the proxy's health check.

## Upgrades

Data lives in the volume, never in the image, so an upgrade replaces the container:

1. Take a backup (`POST /api/admin/backups`, see the
   [operations guide](operations.md#backups)) or copy the volume.
2. Bump the engine version in the Game (see [docs/upgrading/](../upgrading/README.md)) and
   rebuild: `docker build -t toygame .` (or `docker compose build`).
3. Replace the container: `docker rm -f toygame` and the same `docker run` as above (or
   `docker compose up -d`). The new server migrates the database at start.

Deploy the server and the client together: they are one image, so a rebuilt image always matches.
Players with an old page open are asked to reload it (TAE8978).

## Tested

- Date: 2026-12-07.
- Machine: the CI job `template-docker` (`ubuntu-latest` GitHub-hosted runner, Docker engine of
  the runner); it runs `deno task template:smoke --mode docker` on every pull request: build the
  base template's image, check its size, run it on a new volume (`/healthz`, `/readyz`, register
  an Account), replace the container on the same volume and sign in with the same Account.
- Versions: ToyArtEngine 0.1.0, .NET SDK 11.0.100, Deno 2.9.5, base images `11.0-resolute`.
- Result: recorded by the first CI run of the job; the image size is printed in its log.
- Deviations: the `compose.yaml` with Caddy has not been run yet.
