# Deploying a Game

A ToyArtEngine Game ships as one Native AOT server binary with the client embedded: the server
serves the page, the HTTP API, the realtime endpoint `/ws` and the health probes on one origin, and
keeps its state in one SQLite file plus a folder of Asset bytes. These guides take that binary from
a Game folder (made with `dotnet new toyart-game` or a Starter Template) to Players.

The examples use a Game called `ToyGame` (folder `ToyGame/`, binary `ToyGame.Server`, Project id
`toygame`); replace the names with yours.

## Which guide

| Situation                                                       | Guide                                   |
| --------------------------------------------------------------- | --------------------------------------- |
| A small VPS or any Linux machine you control, with `systemd`    | [single-binary.md](single-binary.md)    |
| A container host, an orchestrator or `docker compose`           | [docker.md](docker.md)                  |
| Friends on the same home or office network, no internet hosting | [lan.md](lan.md)                        |
| Scheduled backups, copying them off the machine, restoring      | [backups.md](backups.md)                |
| Running the server: admin API, metrics, audit log, moving data  | [operations.md](operations.md)          |
| A new engine version for a Game that is already deployed        | [../upgrading/](../upgrading/README.md) |

Every guide ends with a **Tested** section that records when it was last followed, on what, and
what differed.

## Production checklist

Outside Development the server is strict by default; these are the settings a public server
needs. Keys are shown in configuration form (`ToyArt:Auth:SigningKey`) and are set as environment
variables in the double-underscore form (`TOYART__AUTH__SIGNINGKEY`).

1. **Signing key.** `ToyArt:Auth:SigningKey`, a base64 value of at least 32 bytes
   (`openssl rand -base64 32`). Without it the server stops at start with
   [TAE8501](../errors.md#tae8501). Keep it secret and keep it stable: a new key signs every
   Player out. Rotate with `Auth:PreviousSigningKey`.
2. **Admins.** `ToyArt:Auth:Admins` lists the usernames that receive the `admin` role when they
   sign in (`TOYART__AUTH__ADMINS__0=<username>`). Register that Account first, then sign in once.
   Every role change is recorded in the Audit Log.
3. **HTTPS.** Players sign in, so the page must be served over HTTPS: through a reverse proxy that
   terminates TLS (Caddy, nginx, a cloud load balancer) or through Kestrel with a certificate
   ([single-binary.md](single-binary.md#https)). Refresh cookies are marked `Secure` outside
   Development, and browsers drop them on a plain `http://` address that is not `localhost`.
4. **Forwarded headers.** Behind a proxy, set `ToyArt:Hosting:ForwardedHeaders` to `true`. The
   server trusts `X-Forwarded-For` and `X-Forwarded-Proto` **only from loopback plus the addresses
   in `ToyArt:Hosting:KnownProxies` and the CIDR ranges in `ToyArt:Hosting:KnownNetworks`**; from
   any other peer the headers are ignored. A proxy on another machine or in another container must
   be listed, or rate limits apply to all Players together and cookies are not marked secure.
   `X-Forwarded-Host` is never applied.
5. **Backups off the machine.** Scheduled backups are on outside Development (every 6 h, 7 kept)
   and land on the same disk as the database. Copy the backup folder somewhere else on a schedule
   ([backups.md](backups.md)).
6. **Admin port.** The admin API (`/api/admin/*`) answers anyone with the `admin` role or an Admin
   API Key, on every port. Set `ToyArt:Admin:Port` to a port that only listens on `127.0.0.1`, so
   admin routes cannot be reached from the internet at all ([operations.md](operations.md#the-admin-port)).
7. **Same version everywhere.** The client and server of a Game come from one build. A Player with
   a page from an older build is refused at the handshake with
   [TAE8978](../errors.md#tae8978) and sees a Screen that asks for a reload; deploy the binary as
   one unit and nothing else is needed.

## Where data lives

| What                                                              | Setting                       | Default (relative to the working directory)  |
| ----------------------------------------------------------------- | ----------------------------- | -------------------------------------------- |
| Accounts, Project revisions, Game Worlds, Player saves, audit log | `ToyArt:Storage:DatabasePath` | `toyart.db` (the template sets `toygame.db`) |
| Uploaded Asset bytes                                              | `ToyArt:Storage:DataRoot`     | `toyart-data/`                               |
| Backups                                                           | `ToyArt:Backups:Directory`    | `toyart-backups/`                            |

Relative paths are resolved against the content root, which is the working directory of the
process. Put all three on a disk that survives a redeploy (the Docker image uses the volume
`/data`). The Content Folder of the Game is not data: it is in git and embedded in the binary, and
edits made in the editor on a deployed server are revisions in the database.
