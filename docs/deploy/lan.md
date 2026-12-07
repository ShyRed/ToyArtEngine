# Playing a Game on a local network

One computer runs the Game server; phones, tablets and other computers on the same network open
its address in a browser. No internet hosting, no domain and no certificate are needed for a
playtest at a desk or a session at home.

The examples use a Game called `ToyGame` (folder `ToyGame/`, binary `ToyGame.Server`); replace the
names with yours.

## Listen on every interface

The template's `Server/appsettings.json` sets `Urls` to `http://localhost:5000`, which only the
computer itself can reach. Override it with an address that binds all interfaces, `0.0.0.0`:

```sh
# From the Game folder, in Development (the Dev Proxy starts Vite; edits reload on every device)
dotnet run --project Server -- --urls http://0.0.0.0:5000

# Or the published binary (Production; see below for what changes)
./ToyGame.Server --urls http://0.0.0.0:5000
```

`URLS=http://0.0.0.0:5000` as an environment variable does the same. `http://+:5000`,
`http://*:5000` and `http://[::]:5000` work too.

## The `LAN URL` lines

When an address binds all interfaces, the server logs one line per network address of the
computer after start (log category `ToyArtEngine.Server`):

```text
info: ToyArtEngine.Server[0]
      LAN URL: http://192.168.1.20:5000
```

Type that URL on the other device. Only addresses that are up, IPv4, not loopback and not
link-local (`169.254.x.x`) are listed, so a computer with Wi-Fi and a wired connection prints two
lines; use the one on the network the other devices are in. No line appears when the computer has
no such address, or when `ToyArt:Hosting:LogLanUrls` is `false`. Invite links
(`game.room.inviteLink()`) use the address the page was opened with, so share them from a device
that opened the LAN URL, not `localhost`.

## Firewall prompts

The first time the server listens on all interfaces, the operating system may ask whether to allow
it:

- **Windows:** the Windows Defender Firewall dialog names `ToyGame.Server` (or `dotnet` when started
  with `dotnet run`). Allow it on **private** networks only, and make sure the home network is set
  to private in the network settings. Without the rule, other devices time out.
- **macOS:** "Do you want the application to accept incoming network connections?" Allow.
- **Linux:** with `ufw` active, `sudo ufw allow from 192.168.1.0/24 to any port 5000 proto tcp`.

Some guest and public Wi-Fi networks isolate devices from each other; then no firewall setting
helps and a phone cannot reach the computer.

## Development or Production on a LAN

|                             | Development (`dotnet run`)                                | Production (the published binary)                            |
| --------------------------- | --------------------------------------------------------- | ------------------------------------------------------------ |
| Client                      | Vite through the Dev Proxy; code edits reach every device | Embedded in the binary                                       |
| Signing key                 | Generated per run: every restart signs everyone out       | Required (`TOYART__AUTH__SIGNINGKEY`), else TAE8501 at start |
| Editing the Project         | Every Account may edit (`Auth:DevelopmentEditors`)        | Only Accounts with the `editor` role                         |
| Editor saves                | Into the Content Folder (files mode, in git)              | Revisions in the database                                    |
| Backups                     | Off                                                       | Every 6 h into `toyart-backups/`                             |
| Staying signed in over HTTP | Works                                                     | **Not across a reload** (see below)                          |

Use Development for playtests among people you trust: everyone on the network can open the editor
and change the Project. Use Production for anything else.

**Production over plain HTTP.** Outside Development the refresh cookie is marked `Secure`, and
browsers refuse a secure cookie from an `http://` address other than `localhost`. Players can sign
in and play, but a reload signs them out, and a guest gets a new Guest Account on every reload (its
saves stay with the old one). To keep sessions, serve HTTPS: a Kestrel endpoint with a certificate
the devices trust ([single-binary.md](single-binary.md#https)), or a reverse proxy with an internal
certificate. For a short session without accounts that matter, plain HTTP is fine.

## Same engine version for everyone

Every device loads the page from the host computer, so clients always match the server. After the
host restarts with a new build, a device that kept the old page open is refused at the handshake
(TAE8978) and sees the version Screen with both versions ("Your version: 0.1.0 · Server: 0.2.0")
and a Reload button. Reloading fixes it; nothing has to be installed on the other devices.

## Tested

2026-12-07, Windows 11, Development, the engine DevHost started with
`--urls http://0.0.0.0:5091`: the log listed one `LAN URL` line with the computer's Wi-Fi
address, and `/healthz` and `/readyz` answered on that address. The request came from the same
computer through its LAN address; a second device and the firewall prompt were not tried, and the
published binary in Production was not run on a LAN.
