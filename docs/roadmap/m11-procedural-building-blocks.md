# M11 Procedural Building Blocks

**Status:** in progress (integrated on `feat/m11-procedural-building-blocks`, CI pending) · **Depends on:** [M08](m08-editor-v1.md) · **Features:** 17 · [Roadmap](README.md)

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

- `packages/procgen` with Generators, presets (`tree.round-oak`, `rock.pebble-cluster`, `house.cottage`, ...)
  and Recipe validation; C# seed derivation sharing PROC-03 test vectors.
- `deno task procgen:preview <generator-or-preset> --seed 42 --count 9`.
- Editor grid brush for Kit Pieces (XZ for top-down, XY at a depth layer for side-scroller).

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

## Risks / open questions

- Mesh boolean union is costly; keep it to simple convex cases or replace with overlapping merges.
- Worker bundling of Generators under Vite with Deno; transferable buffers for geometry.
- Grammar expressiveness vs readability: keep operators to split, repeat, extrude, attach.

## Related ADRs

[0017](../adr/0017-critical-server-cosmetic-client-generation.md), [0006](../adr/0006-code-first-authoring-with-json-assets.md),
[0013](../adr/0013-one-style-system-two-presets.md). Spec: `docs/art-style/asset-authoring.md`.
