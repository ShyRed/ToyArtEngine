# Deploying a Game as a single binary

The smallest deployment: one Linux machine (a small VPS is enough for a few Rooms), the Game's
Native AOT binary run by `systemd`, and HTTPS either through a reverse proxy or through Kestrel
itself. Nothing else is installed on the server: no .NET runtime, no Deno, no database server.

The examples use a Game called `ToyGame` (folder `ToyGame/`, binary `ToyGame.Server`) and the
host name `game.example.com`; replace them with yours.

## Publish

Native AOT compiles for the operating system it runs on, so publish on Linux: the server itself,
another Linux machine, WSL, or CI. The build machine needs the .NET SDK (`global.json` of the
Game), Deno (the client build), `clang` and `zlib1g-dev` (the native link).

```sh
cd ToyGame
dotnet publish Server -c Release -r linux-x64 -o publish   # linux-arm64 on an arm64 machine
```

`publish/` then holds what the server needs:

| File               | What it is                                                                       |
| ------------------ | -------------------------------------------------------------------------------- |
| `ToyGame.Server`   | The server with the built client embedded                                        |
| `libe_sqlite3.so`  | The SQLite library, loaded from beside the binary                                |
| `appsettings.json` | The Game's settings: `Urls`, the Project id, the database file name, Room limits |

Leave out `appsettings.Development.json` and the debug symbols (`*.dbg`). Copy the three files to
the server, for example into `/opt/toygame/`:

```sh
ssh game.example.com 'sudo mkdir -p /opt/toygame'
scp publish/ToyGame.Server publish/libe_sqlite3.so publish/appsettings.json game.example.com:/tmp/
ssh game.example.com 'sudo mv /tmp/ToyGame.Server /tmp/libe_sqlite3.so /tmp/appsettings.json /opt/toygame/'
```

The binary and the page always come from the same build, so they always agree on the engine
version (TAE8978 only reaches Players who still have a page of the previous build open; the
version Screen asks them to reload).

## Data paths and secrets

Keep the data outside the program folder, so a new binary never touches it:

```sh
sudo useradd --system --home /var/lib/toygame --shell /usr/sbin/nologin toygame
sudo mkdir -p /var/lib/toygame /etc/toygame
sudo chown toygame:toygame /var/lib/toygame
```

`/etc/toygame/toygame.env` holds the settings that differ per server; make it readable by root only
(`sudo chmod 600 /etc/toygame/toygame.env`), because it holds the signing key:

```sh
# /etc/toygame/toygame.env
TOYART__AUTH__SIGNINGKEY=<openssl rand -base64 32>
TOYART__AUTH__ADMINS__0=<your username>
TOYART__STORAGE__DATABASEPATH=/var/lib/toygame/toygame.db
TOYART__STORAGE__DATAROOT=/var/lib/toygame/toyart-data
TOYART__BACKUPS__DIRECTORY=/var/lib/toygame/backups
```

Without the signing key the server stops at start with TAE8501. Changing it later signs every
Player out.

## The `systemd` unit

```ini
# /etc/systemd/system/toygame.service
[Unit]
Description=ToyGame server
After=network-online.target
Wants=network-online.target

[Service]
User=toygame
Group=toygame
WorkingDirectory=/opt/toygame
ExecStart=/opt/toygame/ToyGame.Server
EnvironmentFile=/etc/toygame/toygame.env
Restart=on-failure
# The server finishes its Rooms, flushes Game Worlds and Player saves on SIGTERM.
KillSignal=SIGTERM
TimeoutStopSec=30
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/lib/toygame
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now toygame
journalctl -u toygame -f          # JSON log lines outside Development
curl -s http://localhost:5000/readyz
```

The working directory is the content root: `appsettings.json` is read from there. The template's
`appsettings.json` sets `Urls` to `http://localhost:5000`, so the server listens on loopback only and
a reverse proxy in front of it is the only way in. `TimeoutStopSec` leaves room for the graceful
shutdown (`ToyArt:Persistence:ShutdownTimeout`, 10 s by default).

## HTTPS

### Through a reverse proxy (Caddy)

Caddy obtains and renews certificates by itself and forwards WebSockets without extra settings.
Install it from its own package repository, then:

```text
# /etc/caddy/Caddyfile
game.example.com {
	reverse_proxy 127.0.0.1:5000
}
```

Tell the Game server to apply the forwarded headers Caddy sends. Add to `toygame.env`:

```sh
TOYART__HOSTING__FORWARDEDHEADERS=true
TOYART__HOSTING__KNOWNPROXIES__0=127.0.0.1
```

Forwarded headers are trusted **only from loopback plus `KnownProxies` and `KnownNetworks`**. Caddy
on the same machine connects over loopback, which is trusted anyway; listing `127.0.0.1` names it
explicitly and keeps the start-up warning "forwarded headers are trusted only from loopback" out of
the log. A proxy on another machine must be listed by its address (`KNOWNPROXIES__0=10.0.0.5`) or
its network (`KNOWNNETWORKS__0=10.0.0.0/24`); otherwise the server sees every request as coming
from the proxy over HTTP, rate limits apply to all Players together and refresh cookies are not
marked secure.

Open ports 80 and 443 in the firewall (Caddy needs 80 for the certificate challenge), and not port
5000.

### Through Kestrel with a PEM pair

Without a proxy the server terminates TLS itself. Kestrel endpoints replace `Urls`, so name every
listener; binding ports below 1024 needs a capability in the unit:

```sh
# toygame.env
Kestrel__Endpoints__Http__Url=http://0.0.0.0:80
Kestrel__Endpoints__Https__Url=https://0.0.0.0:443
Kestrel__Endpoints__Https__Certificate__Path=/etc/toygame/tls/fullchain.pem
Kestrel__Endpoints__Https__Certificate__KeyPath=/etc/toygame/tls/privkey.pem
TOYART__HOSTING__HTTPSREDIRECT=true
```

```ini
# in [Service] of toygame.service
AmbientCapabilities=CAP_NET_BIND_SERVICE
```

`HttpsRedirect` sends plain HTTP requests to HTTPS, except `/healthz` and `/readyz` (probes speak
HTTP). HSTS is on for HTTPS answers outside Development (`ToyArt:Security:Hsts`). A PFX file works
too (`Certificate__Path` plus `Certificate__Password`). The certificate files must be readable by
the `toygame` user; restart the service after renewing them.

## Admin access

Keep the admin API off the public listener: add a loopback-only admin port and reach it through an
SSH tunnel.

```sh
# toygame.env (with Caddy in front)
URLS=http://127.0.0.1:5000;http://127.0.0.1:5081
TOYART__ADMIN__PORT=5081
TOYART__ADMIN__APIKEYS__0__NAME=ops
TOYART__ADMIN__APIKEYS__0__KEY=<openssl rand -hex 32>
```

```sh
ssh -L 5081:127.0.0.1:5081 game.example.com
curl -s http://127.0.0.1:5081/api/admin/status -H "X-ToyArt-Admin-Key: $KEY"
```

With Kestrel endpoints, add `Kestrel__Endpoints__Admin__Url=http://127.0.0.1:5081` instead of
`URLS`. More in [operations.md](operations.md).

## Upgrades

1. Take a backup: `POST /api/admin/backups` ([operations.md](operations.md#backups)).
2. Bump the engine version in the Game ([docs/upgrading/](../upgrading/README.md)) and publish
   again.
3. Copy the new `ToyGame.Server` (and `libe_sqlite3.so` and `appsettings.json` when they changed)
   over the old ones and `sudo systemctl restart toygame`. The server migrates the database at
   start.

Players with a page of the old build open see the version Screen and reload.

## Tested

Not yet followed on a clean machine; recorded here when done.
