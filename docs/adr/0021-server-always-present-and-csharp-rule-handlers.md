# 0021. The server is always present; Game Developers write C# for critical logic only

- Status: Accepted
- Date: 2026-11-27

## Context

Persistence, the in-game editor's saves, Critical Generators and accounts all live on the server
(ADRs 0009, 0017). Supporting a serverless mode in parallel would duplicate these features in TS and
create a second code path.

## Decision

- **A ToyArtEngine game always runs against a server**, even single-player (a local or hosted server).
  In dev, one command (`dotnet run` in `Server/`, or `deno task dev` in `client/`) starts server and client.
- A **static-export mode** (no server) is a later roadmap item, not v1.
- `dotnet new toyart-game` produces `Server/` (a C# project referencing `ToyArtEngine.Server`) and
  `client/` (a Deno + Vite project).
- **C# in a Game** is for: **Critical Generators** and optional **Rule Handlers** that validate and execute
  **Game Actions** (inventory, crafting, trades, quest progress).
- **Day-to-day gameplay** (movement, physics, combat feel, UI) stays in **TS**.

## Consequences

Positive:

- One code path for single-player and multiplayer; adding multiplayer later is a config change.
- Cheat-sensitive rules have an obvious home.

Negative:

- Game Developers need the .NET SDK and must run a server even for single-player prototypes.
- Hosting a game requires running a process (one Native AOT binary or Docker image), not just static files.
- Two languages in every Game; docs must make the TS/C# boundary very clear.

## Alternatives considered

- **Static export as a first-class mode.** Easier hosting, but duplicates persistence and generation in TS.
- **Gameplay in C# on the server too.** Conflicts with Distributed Authority (ADR 0008) and splits game
  feel code across languages.
- **TS-only games with a generic server.** No place for custom Critical Generators or rules.
