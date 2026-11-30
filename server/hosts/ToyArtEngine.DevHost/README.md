# ToyArtEngine.DevHost

Executable used while developing the engine itself. It hosts `ToyArtEngine.Server` from source
(project reference, no NuGet publish needed), serves `apps/sandbox` and is published as a Native AOT
binary (`PublishAot=true`, `InvariantGlobalization=true`).

```csharp
var builder = WebApplication.CreateSlimBuilder(args);
builder.AddToyArtEngine().UseEmbeddedClient(typeof(Program).Assembly);
var app = builder.Build();
app.MapToyArtEngine();
app.Run();
```

## Development

```sh
deno task dev                                              # same as the next line
dotnet run --project server/hosts/ToyArtEngine.DevHost     # open http://localhost:5080
```

The DevHost listens on `http://localhost:5080` and is the one origin the browser sees:

- `/healthz`, `/readyz` and `/api/*` are answered by the engine endpoints.
- Everything else goes through the **Dev Proxy** to Vite at `http://localhost:5173`, WebSocket HMR
  included. When nothing answers there, the DevHost starts Vite itself (`deno task dev:vite` from
  the repository root) and stops it on shutdown. If Vite is already running, nothing is started.
- The Project `sandbox` runs in **files mode**: documents saved and Assets uploaded through the API
  are written into `apps/sandbox/content/`, so they land in git and Vite reloads them in place.
- Every Account may edit the Project (`ToyArt:Auth:DevelopmentEditors`), and a missing signing key
  is replaced by a random one per process (access tokens do not survive a restart; refresh cookies
  do).

State lives in `toyart-dev.db` and `toyart-dev-data/` next to the DevHost (both git-ignored); delete
them to start over.

## Configuration

`appsettings.json` (every environment): `Urls` `http://localhost:5080`, `ToyArt:Project:Id`
`sandbox`, `ToyArt:Storage:DatabasePath` `toyart-dev.db`, `ToyArt:Storage:DataRoot`
`toyart-dev-data`. `appsettings.Development.json`: `ToyArt:Project:ContentRoot`
`../../../apps/sandbox/content` and the Vite command (`Dev:ViteCommand` `deno`,
`Dev:ViteArguments` `["task", "dev:vite"]`, `Dev:ViteWorkingDirectory` `../../..`).

Environment variables override any key in the double-underscore form, for example
`TOYART__AUTH__SIGNINGKEY` or `TOYART__RATELIMITS__PERIPPERMINUTE=1000`. Every key is listed in the
[server README](../../src/ToyArtEngine.Server/README.md#configuration).

## Publishing

```sh
deno task --cwd apps/sandbox build                         # apps/sandbox/dist, embedded in Release
dotnet publish server/hosts/ToyArtEngine.DevHost -c Release -r linux-x64 -o publish   # also win-x64, linux-arm64
cd publish   # the binary reads appsettings.json from its working directory (Urls, Project id, paths)
TOYART__AUTH__SIGNINGKEY=$(openssl rand -base64 32) ./ToyArtEngine.DevHost
```

A Release build embeds `apps/sandbox/dist/**` (as `toyart-client/…` resources) when the folder
exists, and prints a message otherwise. The published folder is one executable plus the `e_sqlite3`
native library beside it. Outside Development the binary needs a signing key and stops with
**TAE8501** without one; `ToyArt:Client:Directory` can point at a client folder instead of the
embedded one.

Windows Native AOT publish needs the Visual Studio C++ workload, so CI publishes all three RIDs on
native runners and smoke-tests each binary (`deno task server:smoke <binary>`: `/healthz`,
`/readyz`, the embedded `index.html` with security headers, a guest sign-in, and the missing-key
failure).
