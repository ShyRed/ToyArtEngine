# ToyArtEngine.Client

Packaging-only NuGet package (built with the `Microsoft.Build.NoTargets` SDK; no assembly). It
delivers the ToyArtEngine TypeScript client engine to games created from the `toyart-game` template.

## What the package contains

| Package path                                  | Content                                                                                                                                                                                                                                                                            |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `engine/<package>/**`                         | `*.ts` files and `deno.json` of every engine package from the repo's `packages/` folder (e.g. `engine/core/mod.ts`). Tests (`*_test.ts`, `*.test.ts`, `test/`, `tests/`) and build output (`dist/`, `build/`, `node_modules/`, `.vite/`) are excluded. Later: the prebuilt editor. |
| `buildTransitive/ToyArtEngine.Client.targets` | The sync target described below.                                                                                                                                                                                                                                                   |

## Sync into the game client

Any project that references this package (directly or transitively, usually the game's
`Server/<Game>.Server.csproj`) imports `ToyArtEngine.Client.targets`. Its `ToyArtSyncClientEngine`
target runs after `Restore` and before `BeforeBuild` and copies

```
<nuget package>/engine/**  ->  $(ToyArtClientDirectory)/.toyart/engine/**
```

The copy is incremental (target `Inputs`/`Outputs` plus `SkipUnchangedFiles`). Files removed in a
newer engine version are not deleted yet; delete `.toyart/` to force a clean sync.

| MSBuild property         | Default                                | Meaning                          |
| ------------------------ | -------------------------------------- | -------------------------------- |
| `ToyArtClientDirectory`  | `$(MSBuildProjectDirectory)/../client` | The game's Deno client project.  |
| `ToyArtSyncClientEngine` | `true`                                 | Set to `false` to skip the sync. |

The game's `client/deno.json` import map points each `@toyart/<name>` specifier at
`./.toyart/engine/<name>/mod.ts`. The `.toyart/` folder is generated and must be gitignored.

## Engine development

Inside the engine repo nothing is synced: samples and `apps/sandbox` import the workspace
packages directly. Pack with `dotnet pack -c Release -o artifacts/packages` from the repo root.
