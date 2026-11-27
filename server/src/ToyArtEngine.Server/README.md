# ToyArtEngine.Server

ASP.NET Core class library that turns a web app into a ToyArtEngine game server. It is Native AOT
compatible (`IsAotCompatible=true`): no reflection-based JSON and no runtime code generation.

```csharp
var builder = WebApplication.CreateSlimBuilder(args);
builder.Services.AddToyArt(options => options.MaxPlayersPerRoom = 16);

var app = builder.Build();
app.MapToyArt(); // GET /api/health -> {"status":"ok","version":"0.1.0"}
app.Run();
```

## Public API today

| Type | Purpose |
| --- | --- |
| `ToyArtServiceCollectionExtensions.AddToyArt` | Registers services and `ToyArtOptions`. |
| `ToyArtEndpointRouteBuilderExtensions.MapToyArt` | Maps the HTTP endpoints (`GET /api/health`). |
| `ToyArtOptions` | Settings; hosts bind them from the `ToyArt` configuration section. |
| `HealthResponse` | Body of `GET /api/health`. |
| `EngineVersion.Current` | Engine version string without build metadata. |

Every JSON DTO must be registered in `ToyArtJsonContext` (source-generated, AOT safe). Endpoints use
`RequestDelegate` handlers or other AOT-safe overloads; the build fails on trim/AOT analyzer warnings.

## Planned modules

Each module gets its own folder and namespace (`ToyArtEngine.Server.<Module>`) when its milestone
starts. Folders are only created once they contain code.

| Folder | Responsibility |
| --- | --- |
| `Hosting/` | `AddToyArt`/`MapToyArt` wiring, configuration, serving the built game (static files), dev proxy to the Vite dev server. |
| `Networking/` | WebSocket endpoint, MessagePack framing (types from `ToyArtEngine.Protocol`), sessions, rooms (default 8 players) and shared worlds (default 64 players), 20 Hz tick, interest management by chunk, entity ownership (distributed authority) and sanity checks. |
| `Persistence/` | `Microsoft.Data.Sqlite` connection factory, plain-SQL migration files, thin hand-written repository classes (no EF Core) for worlds, chunk edit layers, player state and the critical-generator cache. |
| `Auth/` | Guest accounts, username/password and tokens behind an interface so OAuth can be added later. |
| `Assets/` | Project and asset storage API used by the in-game editor (levels, prefabs, recipes, imported files). |
| `Generation/` | Critical-generator framework: seeded, versioned, deterministic C# generators whose compact output is cached per (world, chunk, generator, version, seed) and sent to clients; authoritative rule handlers (inventory, crafting, trades, quests). |
