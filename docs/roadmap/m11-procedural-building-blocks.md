# M11 Procedural Building Blocks

**Status:** done (verified locally; CI on the PR) · **Depends on:** [M08](m08-editor-v1.md) · **Features:** 17 · [Roadmap](README.md)

## Goal

Cosmetic Generators in TypeScript produce toy-scale meshes, modular Kit Pieces, houses from a simple
shape grammar, plants, rocks and decor scatter, running in a Web Worker pool. Recipes and Generator
presets are JSON, so a new tree or house type is a data file, and Kit Pieces can be painted in the editor.

## Why now

Procedural building blocks and materials are priority 1 of the procedural systems ([ADR 0017](../adr/0017-critical-server-cosmetic-client-generation.md)). They give the
editor (M08) its most productive tool and supply the cosmetic half that dresses Critical Data in M12
and fills Chunks in M13.

## Scope

| Area      | Feature IDs                                 | Notes                                                                                                                                              |
| --------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Framework | PROC-02, PROC-03, PROC-04, PROC-15, PROC-16 | Recipes (same format for cosmetic and critical steps), seed derivation in TS **and** C#, worker pool (max 4), variation helpers, Generator presets |
| Meshes    | PROC-05, PROC-06, PROC-07, PROC-08, PROC-09 | Toy primitives with bevels, Kit Pieces with sockets and auto-tiling, building grammar, plants/trees, rocks                                         |
| Placement | PROC-11, REN-18                             | Poisson/density scatter (25/60/100 % by Quality Preset), instancing with wind sway                                                                 |
| Tools     | PROC-17, EDT-09, DEV-24                     | Bake to GLB/KTX2 with Recipe metadata, Kit Piece painting in the editor, preview contact sheets                                                    |
| Budgets   | PERF-06, PERF-07                            | Merged static geometry and instancing; generation off the main thread                                                                              |

## Deliverables

- `packages/procgen` (`@toyart/procgen`): the startup API (Plugin, `recipe` and `kitGrid`
  Components, seed hierarchy, types) and the on-demand `@toyart/procgen/generators` subpath with
  `MeshData`/`MeshBuilder`, toy primitives and mesh ops, the `kitPiece`, `building`, `plant`,
  `rock` and `decorScatter` Generators, 22 shipped Generator Presets (`tree.round-oak`,
  `rock.pebble-cluster`, `house.cottage`, ...), Recipe validation and `runRecipe`, the Generation
  Pool of module workers and the dependency-free GLB writer with Bake Metadata.
- C# `ToyArtEngine.Server.Generation.SeedHierarchy`, sharing `schemas/fixtures/seed-hierarchy.json`
  with TypeScript.
- Render: instanced batches with wind sway, per-instance tint and distance fade; Static Batches per
  Chunk and Material Family merged in a worker; `decorDensity` per Quality Preset; the
  `generatedContent` Resource (`whenIdle`, stats in `renderInfo().generated`).
- Engine: `game.generation` (`run`, `whenIdle`, `recipes`), Project Recipes from
  `content/recipes/*.recipe.json`, Kit Grid colliders, engine catalog format 2 listing Recipes.
- Editor: the Kit brush (B) on XZ or XY with auto-tiling, erase, rotation, layers and one undo step
  per stroke; Recipe drops; the overrides inspector; Bake to GLB.
- Tools: `deno task procgen:preview` (CPU contact sheets; `--all` in CI, uploaded as the
  `procgen-previews` artifact) and `deno task procgen:bake` with `--verify`.
- Sandbox Levels `level.procgen-village` and `level.procgen-grass`, the Project Recipe
  `tree.tall-pine.recipe.json`, and the `procgen` e2e shard.
- ADRs 0077-0081 and the [M11 runtime API contract](../architecture/m11-runtime-api.md).

## Exit criteria

- PROC-03 test vectors give identical seeds in `deno test` and `dotnet test`.
- Every built-in Generator returns byte-identical output for the same seed and params within one build
  (hash test); `procgen:preview` writes a contact sheet PNG for each preset in CI.
- A sample Recipe builds a village (at least 10 grammar houses, trees, rocks, scatter) on a 64 m Level;
  during generation no main-thread task exceeds 50 ms (PerformanceObserver long-task check).
- 10,000 grass instances render in at most 10 draw calls at 60 fps on desktop `high`.
- Painting a 20 x 20 Kit Piece area auto-tiles corners and edges, is undoable and saves into the Level.
- Adding `tree.tall-pine.recipe.json` (no code) makes the preset appear in `deno task catalog`.
- A baked GLB records its Recipe, Generator Version and seed and regenerates identically.

## Demo

In the editor, paint a walled garden with Kit Pieces, drop a village Recipe next to it, tweak a tree
preset's parameters and watch instances update instantly; bake one house to GLB.

## Feature status

From the [M11 runtime API contract](../architecture/m11-runtime-api.md), confirmed against the
code and tests at integration (deviations are Implementation notes in the contract). Deferred
parts follow contract §18.

| Feature | Status                                                                                                                                                                                                                   |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| PROC-02 | Implemented (`recipe` Data Documents, single-Generator and step Recipes, `extends`, ranges, overrides, placements; `recipe_format_test.ts`, `resolve_params_test.ts`, `run_recipe_test.ts`); Critical steps run with M12 |
| PROC-03 | Implemented (seed hierarchy in TS and C# over `schemas/fixtures/seed-hierarchy.json`; `seed_hierarchy_test.ts`, `SeedHierarchyTests`)                                                                                    |
| PROC-04 | Implemented (module-worker Generation Pool, at most 4, transfer, groups, cancellation, inline fallback; `generation_pool_test.ts`); Chunk unloads with M13                                                               |
| PROC-15 | Implemented (`instanceVariation`, `pickVariant`; `variation_test.ts`)                                                                                                                                                    |
| PROC-16 | Implemented (22 shipped Generator Presets, Project Recipes registered at start, catalog listing; `shipped_presets_test.ts`, `tools/catalog_test.ts`)                                                                     |
| PROC-05 | Implemented (`MeshData`, `MeshBuilder`, six primitives, merge, mirror, shading, hash; primitives and `mesh_ops_test.ts`); boolean union stays overlapping merges                                                         |
| PROC-06 | Implemented (`kitPiece@1`, sockets, auto-tiling, `kitGrid`; `auto_tile_test.ts`, `kit_piece_generator_test.ts`)                                                                                                          |
| PROC-07 | Implemented (grammar with extrude, split, repeat, attach; `building@1`; `evaluate_grammar_test.ts`)                                                                                                                      |
| PROC-08 | Implemented (`plant@1`: trees, bushes, flowers, tufts; `plant_generator_test.ts`)                                                                                                                                        |
| PROC-09 | Implemented (`rock@1`; `rock_generator_test.ts`)                                                                                                                                                                         |
| PROC-11 | Implemented (`decorScatter@1` Poisson disc with avoid shapes, `decorDensity` 0.25/0.6/1; `poisson_disc_test.ts`, `quality_test.ts`); density maps with M12                                                               |
| REN-18  | Implemented (instanced batches with wind sway, per-instance tint and distance fade; `instanced_batches_test.ts`, `procgen.e2e.ts` grass); `BatchedMesh` deferred (§18)                                                   |
| PROC-17 | Implemented for meshes (GLB bake with Bake Metadata, `procgen:bake --verify`, editor bake command; `bake_test.ts`); texture and audio bakes deferred (§18)                                                               |
| EDT-09  | Implemented for Levels (Kit brush, Recipe drop, overrides inspector; `kit_commands_test.ts`, `procgen_paint.e2e.ts`); Edit Layer painting with M13                                                                       |
| DEV-24  | Implemented (`procgen:preview` CPU contact sheets, `--all` in CI; `tools/procgen/preview_test.ts`)                                                                                                                       |
| PERF-06 | Implemented (Static Batches per Chunk and Material Family, instancing; `static_batch_plan_test.ts`, `static_merge_test.ts`, `procgen.e2e.ts` draw calls)                                                                 |
| PERF-07 | Implemented for generation (Generation Pool; no long task over 50 ms while the village generates, `procgen.e2e.ts`)                                                                                                      |

## Dependencies

M08 (editor gizmos, inspector, saves), M03 (PROC-01 framework, procedural materials, Style Presets).

## Verification record

Local runs at the final state after review fixes (Windows 11, Deno 2.9.5, .NET SDK 11.0.100,
Playwright Chromium with SwiftShader).

| Command                                        | Result                                                                                                                                                                                                             |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `TOYART_E2E=1 deno task verify`                | Pass: format check, lint, check, 3,931 TS tests, `test:alloc` (38 gates), `codegen:check`, assets checks, `procgen:preview --all`, build, `check:bundle`, 24 e2e files (14m16s); C# format check, build, 890 tests |
| `deno task check:bundle`                       | Pass: eager chunks +15.6 kB (sandbox) and +14.4 kB (demo) gzip since M05, under the unchanged 16 kB cap, after procgen's generation code moved to `@toyart/procgen/generators`                                     |
| `dotnet pack -c Release -o artifacts/packages` | Passed (`ToyArtEngine.Server`, `.Protocol`, `.Client`, template)                                                                                                                                                   |
| `deno task template:smoke --mode run`          | Passed in 46 s, all 9 steps                                                                                                                                                                                        |
| Browser check (headless Chromium, SwiftShader) | Through `deno task dev`: `level.procgen-village` (3,098 instances in 51 batches, 8 Static Batches) and `level.procgen-grass` (10,000 tufts in 3 batches); the demo reaches its title Screen; no console errors     |
| `deno task template:smoke --mode aot`          | Not run locally (no Visual Studio C++ tools); left to the CI `template-aot` job                                                                                                                                    |

### Exit criteria and their tests

| Exit criterion                                                      | Tests                                                                                                                                                       |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PROC-03 vectors identical in `deno test` and `dotnet test`          | `seed_hierarchy_test.ts`; xUnit `SeedHierarchyTests`, both over `schemas/fixtures/seed-hierarchy.json`                                                      |
| Byte-identical Generator output; a contact sheet per preset in CI   | `generators_hash_test.ts`, `generators_worker_hash_test.ts` (inline and worker); `tools/procgen/preview_test.ts`; `procgen:preview --all` in `deno task ci` |
| A village of at least 10 houses, no main-thread task over 50 ms     | `apps/sandbox/src/procgen_village_test.ts` (headless counts); `procgen.e2e.ts` village (PerformanceObserver long tasks from ready until idle)               |
| 10,000 grass instances in at most 10 draw calls at 60 fps on `high` | `procgen.e2e.ts` grass (instances and draw calls); the 60 fps part is the manual `deno task probe:fps --case procgen-grass` on a real GPU                   |
| A 20 x 20 Kit Piece area auto-tiles, undoes and saves               | `auto_tile_test.ts`, `kit_commands_test.ts`, `kit_grid_content_test.ts`; `procgen_paint.e2e.ts` (real pointer strokes, one Ctrl+Z, the saved Level)         |
| `tree.tall-pine.recipe.json` appears in `deno task catalog`         | `tools/catalog_test.ts`; the sandbox's committed Recipe and `codegen:check`                                                                                 |
| A baked GLB records its Recipe and regenerates identically          | `packages/procgen/src/bake/bake_test.ts`, `tools/procgen/bake_test.ts` (CLI bake, `--verify`, import into a Project)                                        |

## Open issues

- The eager chunks sit at +15.6 kB (sandbox) and +14.4 kB (demo) against the 16 kB cap; the next
  milestone that adds startup code needs more lazy loading or a budget decision.
- Exit criterion 4's 60 fps is not measured in CI (SwiftShader); run
  `deno task probe:fps --case procgen-grass` on a real GPU.
- `level.procgen-village` on `high` draws about 954,000 triangles in 128 draw calls; no triangle
  budget gates generated content yet.
- Levels with `recipe` or `kitGrid` Entities compile one warm-up draw per Material Family and
  variant during the prewarm, which adds Level-load time (about 2 s in SwiftShader).
- Importing a baked GLB logs one TAE7110 warning: generated UVs are in meters, so TEXCOORD_0 is
  not quantized (contract §14.4).
- The editor does not show render's generation errors yet; they live on the render class, not on
  `GeneratedContentApi` (contract §11.8).
- Render has no per-Recipe instance counts, so the village e2e counts houses by running the Recipe
  again through `game.generation.run()` (contract §16.1).
- A Game that is created but not started has no shipped Generators or Generator Presets in its
  Resources until `loadGenerators(world)` resolves; `generationPool.get()` before that is TAE7915.
- `procgen_paint.e2e.ts` takes about 35-50 s locally and about 100 s on CI (the whole `procgen`
  job about 3 minutes) since the CI fix (contract §16.1); before it, the job hit its 10-minute
  timeout.
- The village's 50 ms long-task gate holds on CI with no long task in the window, but a slower
  runner whose plain Frames of the village approach 50 ms (as under 4x CPU throttling locally)
  would fail it without generation being the cause; the test logs an idle window next to the
  generating one to tell the two apart.

- The Snapshot backlog still resynchronizes by dropping the connection (M09 §10.5) when a page
  really stops ticking for 2 s outside a Level change, or after 10 s of backlog. The drop releases
  what the Player holds and fails its pending Room requests; under 6x CPU throttling a drop during
  a Level change (before the change was exempted, contract §16.1) also left both pages in the
  `waiting` phase for over 60 s, which was not investigated further. A protocol message that asks
  for a full Snapshot without a reconnect would remove these side effects.

## Risks / open questions

- Mesh boolean union is costly; keep it to simple convex cases or replace with overlapping merges.
- Worker bundling of Generators under Vite with Deno; transferable buffers for geometry.
- Grammar expressiveness vs readability: keep operators to split, repeat, extrude, attach.

## Related ADRs

[0017](../adr/0017-critical-server-cosmetic-client-generation.md), [0006](../adr/0006-code-first-authoring-with-json-assets.md),
[0013](../adr/0013-one-style-system-two-presets.md). Spec: `docs/art-style/asset-authoring.md`.
