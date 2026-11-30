# M07 First Game Template

**Status:** in progress · **Depends on:** [M06](m06-server-foundations.md) · **Features:** 8 · [Roadmap](README.md)

## Goal

`dotnet new toyart-game` creates a Game (a `Server/` C# project and a `client/` Deno project) that
restores the engine from locally packed NuGet packages, builds, runs with one command and publishes as
one binary. From here on every milestone is also verified inside a freshly generated Game.

## Why now

Pulled forward from the distribution milestone so the engine is dogfooded the way Game Developers will
use it: through `ToyArtEngine.Server`, `ToyArtEngine.Client` and Client Sync, not only the in-repo sandbox.
Packaging problems (MSBuild targets, import maps, file sizes) surface while they are still cheap to fix.

## Scope

| Area           | Feature IDs      | Notes                                                                                                                                                           |
| -------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Packages       | DIST-01, DIST-02 | `ToyArtEngine.Server` and `ToyArtEngine.Client` (engine TS source; prebuilt editor added in M08)                                                                |
| Client Sync    | DIST-03, DIST-12 | `buildTransitive` target copies into `client/.toyart/engine/` only when the version changed; managed import-map block for three.js, Rapier, MessagePack, Preact |
| Template       | DIST-05, DIST-09 | `dotnet new toyart-game`; `dotnet publish` runs `deno task build` and embeds the output                                                                         |
| Tooling and QA | DEV-21, QA-15    | `deno task doctor` + MSBuild prerequisite check; template smoke test in CI                                                                                      |

## Deliverables

- `templates/content/toyart-game/` with `.template.config/template.json`, `Server/`, `client/`
  (Vite app calling `createGame`), `AGENTS.md`, `CLAUDE.md`, `.gitignore` (ignores `client/.toyart/`).
- MSBuild targets in `server/src/ToyArtEngine.Client/buildTransitive/`.
- CI job: pack to a local feed, install the template, generate, build, run and smoke-test a Game.

## Exit criteria

- QA-15 in CI: `dotnet new toyart-game -n SmokeGame`, `dotnet build`, `deno task check` in `client/`, then
  `dotnet run`; Playwright sees the first rendered frame through `window.__toyart`.
- A second `dotnet build` without a version change copies no files (timestamps unchanged).
- The managed block in `client/deno.json` matches the engine's import map versions after sync.
- `dotnet publish -r linux-x64 -c Release` of the Game produces one AOT binary that serves the built client.
- With Deno removed from `PATH`, `dotnet build` fails early with the DEV-21 message and install instructions.
- The engine repo's sandbox and DevHost still build directly against source (DIST-10 unchanged).

## Demo

From an empty folder: `dotnet new toyart-game -n Garden`, `cd Garden`, `dotnet run`; the toy from M01-M05
walks around with HUD and pause menu, served by the Game's own server.

## Dependencies

M06 (hosting library, dev proxy, AOT publish). Engine features from M01-M05 make the template playable.

## Risks / open questions

- Package versions stay `0.0.0-dev.<build>` until M17 introduces lockstep release versioning (DIST-07).
- Package size: the engine source is small, but the prebuilt editor (M08) and decoders add up; measure.
- Client Sync on Windows and Linux: path separators, read-only files, antivirus locks during copy.
- Game-side protocol codegen (NET-24) arrives in M10; the template must leave room for `protocol/schema.ts`.

## Related ADRs

[0014](../adr/0014-nuget-only-distribution.md), [0002](../adr/0002-single-monorepo.md),
[0021](../adr/0021-server-always-present-and-csharp-rule-handlers.md), [0003](../adr/0003-deno-frontend-toolchain.md)
