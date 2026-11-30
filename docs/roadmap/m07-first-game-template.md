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

From the [M07 runtime API contract](../architecture/m07-runtime-api.md), to be confirmed against the
merged code and tests at integration (deviations are Implementation notes in the contract).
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

Local runs on the integration branch, YYYY-MM-DD (Windows 11, Deno 2.9.5, .NET SDK 11.0.100,
Playwright headless shell), after all four streams were merged and the review findings were fixed:

| Command                                          | Result                                                                                                                             |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `deno task format`, `fmt:check`, `lint`, `check` | _TBD_ (now includes the template client)                                                                                           |
| `deno task test`                                 | _TBD_ passed, _TBD_ failed, _TBD_ ignored, _TBD_ min                                                                               |
| `deno task test:alloc`                           | _TBD_                                                                                                                              |
| `deno task codegen:check`, `assets:check`        | _TBD_ (now includes `import-map.json`, `templates/check.deno.json` and the template's Content Folder)                              |
| `deno task build`, `deno task check:bundle`      | _TBD_; eager chunks sandbox _TBD_ kB and demo _TBD_ kB (budget 8 kB, cap 12 kB)                                                    |
| `TOYART_E2E=1 deno task e2e`                     | _TBD_                                                                                                                              |
| `TOYART_E2E=1 deno task verify`                  | _TBD_                                                                                                                              |
| `dotnet pack -c Release -o artifacts/packages`   | _TBD_; `ToyArtEngine.Client` package size _TBD_ MB (**VERIFIED**, no budget yet)                                                   |
| `deno task doctor`                               | _TBD_                                                                                                                              |
| `deno task template:smoke --mode run`            | _TBD_ (sync of _TBD_ files and _TBD_ Managed Imports; second build unchanged; check; first Frame; TAE9701 without Deno), _TBD_ min |
| `deno task template:smoke --mode aot`            | _TBD_ (not run locally if this machine has no Visual Studio C++ tools; runs in the CI `template-aot` job)                          |
| Browser check                                    | _TBD_ (the generated Game through its server on port 5000, the sandbox and the demo on their dev servers; no console errors)       |
| Adversarial review                               | _TBD_                                                                                                                              |

CI (PR #_TBD_): the new jobs `template` _TBD_ and `template-aot` _TBD_ (each at most 10 minutes;
contract §10.3).

## Open issues

- _TBD at integration._ Candidates from the contract's risks (§11.5): whether `_IsPublishing` is set
  early enough on .NET SDK 11.0.100 for `ToyArtBuildClient` (else `PrepareForPublish` plus a second
  compile); whether the first `dotnet run` needed a `deno install` in `client/` before Vite became
  ready; whether the `template` job stayed under 10 minutes or its browser run got its own job.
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
