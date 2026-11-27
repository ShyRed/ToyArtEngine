# 0009. C# .NET 10 Native AOT backend that owns all server concerns

- Status: Accepted (target framework version superseded by [0023](0023-target-dotnet-11.md))
- Date: 2026-11-27

## Context

Every ToyArtEngine game needs multiplayer, persistence, accounts, asset storage for the editor, and a way
to serve the built client. Splitting these across services complicates deployment for small teams.

## Decision

- One ASP.NET Core library, **`ToyArtEngine.Server`** (`net10.0`, `IsAotCompatible`), provides:
  multiplayer Rooms and Open Worlds over WebSockets, world persistence (Chunk Edit Layers, Player state),
  Project/Asset storage and HTTP API, Accounts and auth, the Critical Generator framework, Rule Handler
  dispatch, and static serving of the built client.
- **Auth** is simple: guest accounts, username/password (salted, slow hash), and bearer tokens, behind an
  `IAuthProvider` interface so OAuth can be added later.
- Each Game has its own small executable that references the library. **Native AOT** publishes one
  self-contained binary per platform: `win-x64`, `linux-x64`, `linux-arm64`, plus a Dockerfile.
- Config via `appsettings.json` and environment variables (standard ASP.NET Core configuration).
- Defaults: .NET 10, xUnit v3 tests, central package management (`Directory.Packages.props`), `.slnx`.
- In dev the server reverse-proxies non-API requests to the Vite dev server, so `dotnet run` (or
  `deno task dev`) starts everything.

## Consequences

Positive:

- Deploy = copy one binary (plus the SQLite file); fast startup and low memory.
- Strong typing and good performance for Critical Generators and tick loops.

Negative:

- Native AOT forbids runtime reflection-heavy libraries; every dependency must be AOT-safe (affects
  serialization and data access choices, ADRs 0010 and 0011).
- Game Developers need the .NET SDK in addition to Deno.

## Alternatives considered

- **Node/Deno server in TS.** Same language as the client, but weaker fit for CPU-heavy deterministic
  generation and long-running tick loops; still would need a DB and auth layer.
- **Separate services (auth service, asset CDN, game server).** Over-engineered for the target scale.
- **JIT .NET deployment.** Larger deployments and slower start; AOT costs little if we choose AOT-safe
  libraries from day one.
- **Managed backend-as-a-service.** Vendor lock-in, no custom Critical Generators.
