# ToyGame

A game built with ToyArtEngine.

| Folder | Content |
| --- | --- |
| `Server/` | C# server (`ToyGame.Server.csproj`) referencing the `ToyArtEngine.Server` and `ToyArtEngine.Client` NuGet packages. Put critical generators and authoritative rule handlers here. |
| `client/` | Deno + Vite TypeScript client. Gameplay, physics feel, UI and cosmetic generators live here. |
| `client/.toyart/engine/` | Engine sources synced from the `ToyArtEngine.Client` package on `dotnet restore`/`dotnet build`. Generated; do not edit or commit. |

```sh
dotnet build Server            # restores packages and syncs client/.toyart/engine/
dotnet run --project Server    # http://localhost:5000/api/health
```

Later engine versions add a one-command dev loop (server proxies to the Vite dev server) and
publishing the server as a Native AOT binary that also serves the built client.
