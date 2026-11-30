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

- `templates/content/toyart-game/` with `.template.config/template.json` (`EngineVersion`, new
  `--engine-source <folder>` for a local package feed), `global.json`, `Server/` (`Program.cs` with
  `UseEmbeddedClient`, Development settings that start Vite through the Dev Proxy), `client/` (a
  small playable starter on the public API: a top-down toy on a Level document, a HUD label from
  the String Table, a pause Screen, one headless test), `AGENTS.md`, `CLAUDE.md`, `README.md` and a
  `.gitignore` that ignores `client/.toyart/` and `client/dist/`. The template client is a Project
  of the engine repo: imported, formatted, linted and type-checked there.
- `ToyArtEngine.Client` targets in `server/src/ToyArtEngine.Client/buildTransitive/`:
  `ToyArtCheckPrerequisites` (Deno present and new enough), `ToyArtClientSync` (only when the
  Engine Stamp differs), `ToyArtBuildClient` (`deno task build` while publishing) and
  `ToyArtEmbedClient` (the M06 embed logic, moved here). The DevHost imports the same targets
  from source ([ADR 0062](../adr/0062-games-build-and-publish-through-the-client-targets.md)).
- Client Sync as a dependency-free Deno script shipped in the package (`tools/toolchain/client_sync.ts`)
  and the generated `import-map.json` the Managed Imports come from
  ([ADR 0061](../adr/0061-client-sync-by-a-deno-script-with-managed-imports.md)).
- `deno task doctor` in the engine repo and in every Game (Deno and .NET SDK versions, TAE9702 and
  TAE9703); the new error range TAE97xx in `docs/errors.md`.
- `toyartVite()` in `@toyart/engine/vite`: the Vite plugins every Game needs; the sandbox, the
  demo and the template use it.
- `deno task template:smoke [--mode run|aot|all]` and the CI jobs `template` and `template-aot`:
  pack to a local feed, install the template, generate, build twice, check, run in a browser,
  build without Deno, publish with Native AOT and smoke-test the binary.

## Exit criteria

- QA-15 in CI: `dotnet new toyart-game -n SmokeGame`, `dotnet build`, `deno task check` in `client/`, then
  `dotnet run`; Playwright sees the first rendered frame through `window.__toyart`.
- A second `dotnet build` without a version change copies no files (timestamps unchanged).
- The Managed Imports in `client/deno.json` match the engine's import map versions after sync.
- `dotnet publish -r linux-x64 -c Release` of the Game produces one AOT binary that serves the built client.
- With Deno removed from `PATH`, `dotnet build` fails early with the DEV-21 message and install instructions.
- The engine repo's sandbox and DevHost still build directly against source (DIST-10 unchanged).

## Demo

From an empty folder: `dotnet new toyart-game -n Garden`, `cd Garden`, `dotnet run --project Server`;
a toy made of built-in shapes walks around a small Level with a HUD label and a pause menu, served
by the Game's own server with Vite behind its Dev Proxy.

## Feature status

From the [M07 runtime API contract](../architecture/m07-runtime-api.md), confirmed against the
merged code and tests at integration on 2026-11-30 (deviations are Implementation notes in the contract).
Deferred parts follow contract §12.

| Feature | Status                                                                                                                                                                                                                                                             |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| DIST-01 | Implemented (`ToyArtEngine.Server` consumed from a packed local feed by a generated Game; publishing to nuget.org with M17)                                                                                                                                        |
| DIST-02 | Partial: `ToyArtEngine.Client` packs the engine TS source (`.ts`, `.tsx`, `.json`), the JSON Schemas, the generated `import-map.json`, the Client Sync script and the build targets; the prebuilt editor arrives with M08                                          |
| DIST-03 | Implemented (`ToyArtClientSync` after restore, before build; runs the shipped Deno script only when the Engine Stamp differs; replaces `client/.toyart/engine/` completely; an unchanged build writes no file; ADR 0061)                                           |
| DIST-05 | Implemented (`dotnet new toyart-game` with `EngineVersion` and `--engine-source`; a playable starter on the public API with a Level document, HUD, pause Screen, String Table and a headless test; `AGENTS.md`/`CLAUDE.md` for agents); variants are DIST-06 (M16) |
| DIST-09 | Partial: `dotnet publish` runs `deno task build` (`ToyArtBuildClient`) and embeds `client/dist/` in the Native AOT binary (`ToyArtEmbedClient`, shared with the DevHost; ADR 0062); the Docker image comes with M17                                                |
| DIST-12 | Implemented (Managed Imports: every `@toyart/*` key and the engine's npm pins from the generated `import-map.json`, plus the JSX compiler options; the Game's own keys and order kept; output passes `deno fmt --check`)                                           |
| DEV-21  | Implemented (`deno task doctor` in the repo and in every Game, TAE9702/TAE9703; MSBuild `ToyArtCheckPrerequisites` fails the build early with TAE9701/TAE9702 and install instructions; one source for the minimum versions, tested)                               |
| QA-15   | Implemented (`deno task template:smoke`; CI jobs `template`: generate, build twice, `deno task check`, `dotnet run`, first Frame in Playwright, build without Deno; and `template-aot`: Native AOT publish and `server:smoke` of the Game binary)                  |

## Dependencies

M06 (hosting library, dev proxy, AOT publish). Engine features from M01-M05 make the template playable.

## Verification record

Local runs on the integration branch, 2026-11-30 (Windows 11, Deno 2.9.5, .NET SDK 11.0.100,
Playwright headless shell), after all four streams were merged and the review fixes landed:

| Command                                          | Result                                                                                                                                                                                                                             |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `deno task format`, `fmt:check`, `lint`, `check` | pass (now including the template client; `check` type-checks it with `templates/check.deno.json`)                                                                                                                                  |
| `deno task test`                                 | 2892 passed, 0 failed, 34 ignored (2 min 8 s), then the template client: 2 passed                                                                                                                                                  |
| `deno task test:alloc`                           | 33 passed (19 s)                                                                                                                                                                                                                   |
| `deno task codegen:check`, `assets:check`        | pass (now including `import-map.json`, `templates/check.deno.json` and the template's Content Folder: 4 Assets)                                                                                                                    |
| `deno task build`, `deno task check:bundle`      | pass; eager chunks sandbox 328.4 kB and demo 318.5 kB gzip, unchanged since M06 (+4.4 kB and +4.3 kB since M05; budget 8 kB, cap 12 kB)                                                                                            |
| `TOYART_E2E=1 deno task e2e`                     | 16 passed, 1 ignored (WebGPU), 6 min 54 s; the demo test failed twice at its pause-menu step in 9 runs on this branch (see Open issues)                                                                                            |
| `TOYART_E2E=1 deno task verify`                  | pass (`dotnet build -c Release` 0 warnings, `dotnet test` 409 passed)                                                                                                                                                              |
| `dotnet pack -c Release -o artifacts/packages`   | pass, four packages; `ToyArtEngine.Client` 0.1.0 is 1.5 MB (1,554,540 bytes, 784 engine files; **VERIFIED**, no budget yet)                                                                                                        |
| `deno task doctor`                               | pass in the repo and in a generated Game (Deno 2.9.5, .NET SDK 11.0.100)                                                                                                                                                           |
| `deno task template:smoke --mode run`            | pass in 19 to 45 s: sync of 784 files and 26 Managed Imports (0 changed against the template's `deno.json`); second build changed none of 806 client files; `deno task check`; first Frame in Chromium; TAE9701 without Deno       |
| `deno task template:smoke --mode aot`            | not run locally (this machine has no Visual Studio C++ tools); runs in the CI `template-aot` job                                                                                                                                   |
| Browser check                                    | the generated Game through its own server and Dev Proxy (smoke step 7, no console errors), the sandbox (DevHost) and the demo on their dev servers; in the generated Game also `deno task test`, `build`, `fmt --check` and `lint` |
| Adversarial review                               | three lenses (packaging, template, smoke and CI), three findings confirmed and fixed: `PrivateAssets="all"` on the Client reference, Games ignore an enclosing repo's MSBuild files, one time budget for the smoke browser step    |

CI (PR pending): the new jobs `template` and `template-aot` have not run yet (each at most
10 minutes; contract §10.3). Locally the whole `--mode run` smoke takes under a minute with warm
caches; in CI the setup steps (Deno and npm install, Playwright with its system packages, a cold
NuGet restore) come on top, so a few minutes are expected.

## Open issues

- The demo e2e test (`apps/demo/e2e/demo.e2e.ts`) timed out twice in 9 local runs on this branch
  waiting for the pause menu after Escape (the route itself passed). Nothing in M07 changes the
  demo's runtime (its eager production chunk is the same size as before), it passed 4 of
  4 on the base commit and 7 of the last 7 here (the final verify included), so it looks like a load-dependent flake of the
  key press; watch it in CI.
- `_IsPublishing` is set early enough on .NET SDK 11.0.100: `dotnet publish` of a Game builds
  the client before resources are collected (contract §0.1; checked by stream A).
- The first `dotnet run` needed no `deno install` in `client/`: `deno task check` (smoke step 6)
  installs the npm packages and Vite answered within the readiness timeout.
- Whether the `template` job stays under 10 minutes is settled by its first CI run; if not, its
  browser run moves to its own job (contract §11.5).
- Not verified locally: the Native AOT publish of a Game and `server:smoke` of its binary (the
  binary starts in a temporary folder without `appsettings.json`, so the Project Id falls back to
  the server default); the `template-aot` CI job covers both.
- Games cannot run `deno task assets:import` yet: the template ships its content already imported,
  and the import tools reach Games with the editor (M08 or later, contract §12).
- Packages stay at `VersionPrefix` 0.1.0: a repacked 0.1.0 is only picked up through the isolated
  `NUGET_PACKAGES` folder the smoke test uses; real release versions arrive with M17 (DIST-07).

## Risks / open questions

Resolved by the contract and its ADRs:

- Package versions: no `0.0.0-dev.<build>` versions before M17; the smoke test isolates the NuGet
  cache instead (contract §0).
- Who copies and how the import map stays correct: a Deno script shipped in the package and
  key-owned Managed Imports, no markers in `deno.json`
  ([ADR 0061](../adr/0061-client-sync-by-a-deno-script-with-managed-imports.md)).
- One embed implementation for Games and the DevHost
  ([ADR 0062](../adr/0062-games-build-and-publish-through-the-client-targets.md)).

Still open:

- Package size: the engine source is small, but the prebuilt editor (M08) and decoders add up; the
  size is recorded above, without a budget yet.
- Client Sync on Windows and Linux: path separators, read-only files (handled and tested), antivirus
  locks during copy.
- Game-side protocol codegen (NET-24) arrives in M10; the template leaves room for `protocol/schema.ts`.

## Related ADRs

[0014](../adr/0014-nuget-only-distribution.md), [0002](../adr/0002-single-monorepo.md),
[0021](../adr/0021-server-always-present-and-csharp-rule-handlers.md), [0003](../adr/0003-deno-frontend-toolchain.md),
[0061](../adr/0061-client-sync-by-a-deno-script-with-managed-imports.md),
[0062](../adr/0062-games-build-and-publish-through-the-client-targets.md)
