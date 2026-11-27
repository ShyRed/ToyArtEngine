# M11 Procedural Building Blocks

**Status:** planned · **Depends on:** [M08](m08-editor-v1.md) · **Features:** 17 · [Roadmap](README.md)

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

## Dependencies

M08 (editor gizmos, inspector, saves), M03 (PROC-01 framework, procedural materials, Style Presets).

## Risks / open questions

- Mesh boolean union is costly; keep it to simple convex cases or replace with overlapping merges.
- Worker bundling of Generators under Vite with Deno; transferable buffers for geometry.
- Grammar expressiveness vs readability: keep operators to split, repeat, extrude, attach.

## Related ADRs

[0017](../adr/0017-critical-server-cosmetic-client-generation.md), [0006](../adr/0006-code-first-authoring-with-json-assets.md),
[0013](../adr/0013-one-style-system-two-presets.md). Spec: `docs/art-style/asset-authoring.md`.
