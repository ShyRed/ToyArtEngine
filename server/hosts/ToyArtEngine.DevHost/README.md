# ToyArtEngine.DevHost

Executable used while developing the engine itself. It hosts `ToyArtEngine.Server` from source
(project reference, no NuGet publish needed) and is published as a Native AOT binary
(`PublishAot=true`, `InvariantGlobalization=true`).

```sh
dotnet run --project server/hosts/ToyArtEngine.DevHost     # http://localhost:5080/api/health
dotnet publish server/hosts/ToyArtEngine.DevHost -c Release -r win-x64   # also linux-x64, linux-arm64
```

Configuration: `appsettings.json` (section `ToyArt` binds to `ToyArtOptions`) and environment
variables, e.g. `ToyArt__MaxPlayersPerRoom=16`.

## Later milestones

- **Dev proxy:** in `Development`, requests that are not `/api/*` or the WebSocket endpoint are
  proxied to the Vite dev server of `apps/sandbox` (default `http://localhost:5173`), so one command
  (`dotnet run` here, or `deno task dev` at the repo root, which starts both) serves the whole game
  with hot reload on a single origin.
- **Production:** the built sandbox (`apps/sandbox/dist`) is served as static files by the same
  binary, together with the HTTP API, WebSockets and the SQLite file.
