# M12 Critical Generators

**Status:** in progress · **Depends on:** [M09](m09-protocol-and-rooms.md), [M11](m11-procedural-building-blocks.md) · **Features:** 15 · [Roadmap](README.md)

## Goal

Deterministic, seeded and versioned C# Critical Generators run on the server and produce terrain
heights, Level/dungeon layouts, spawns and gameplay object proxies. Clients receive this compact Critical
Data, dress it with Cosmetic Generators and collide with it, and never regenerate it themselves.

## Why now

Critical Data is the shared ground truth that Open Worlds (M13), NPC navigation and server sanity checks
depend on. Building it for a single Chunk first isolates determinism, caching and delivery from streaming.

## Scope

| Area                | Feature IDs                              | Notes                                                                                                                                                                  |
| ------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Framework           | PROC-20, PROC-25, PROC-26, SRV-16, QA-05 | `Generate(seed, params, chunkKey)` via DI, determinism rules, SQLite cache keyed by (gameWorld, chunkKey, generator, version, seed), background workers, golden hashes |
| Built-in generators | PROC-21, PROC-22, PROC-24, PROC-30       | Terrain heights 65 x 65 per 64 m Chunk, layouts, spawns/resources/loot, gameplay object proxies                                                                        |
| Delivery            | PROC-28                                  | Quantized MessagePack Critical Data messages in the protocol schema                                                                                                    |
| Client side         | PROC-10, PHY-21, PHY-23                  | Terrain mesh, skirts and splat from heights; heightfield and proxy colliders                                                                                           |
| Live editing        | PROC-29, EDT-11                          | Editor parameter change -> server regenerates (300 ms debounce) -> push; cosmetic params preview instantly                                                             |

## Deliverables

- `ToyArtEngine.Server` Generators module (`ICriticalGenerator`, cache repository, worker queue).
- Built-in terrain, layout and spawn Generators with golden-hash fixtures under `server/tests/`.
- Client terrain dressing in `packages/procgen`, heightfield/proxy colliders in `packages/physics`.

## Exit criteria

- QA-05: golden output hashes per Generator + version + seed pass on linux-x64 and linux-arm64 CI runners; a
  hash change without a Generator Version bump fails CI.
- One 65 x 65 terrain Chunk generates in <= 20 ms on the CI runner (PERF-04 share).
- A second request for the same Chunk is served from the SQLite cache; bumping one Generator's version
  invalidates only its rows (test).
- In the template Game, a Level built from a layout Recipe is playable: the character walks on server
  terrain, collides with tree/rock proxies, and collision never depends on cosmetic meshes.
- Changing a terrain parameter in the editor updates the Level on all connected clients within 1 s; changing
  a cosmetic scatter parameter updates instantly on the editing client only.
- A code search shows no Critical Generator logic in `packages/` (clients only decode Critical Data).

## Demo

Open a generated dungeon Level in the editor, drag the "room count" slider and watch the server rebuild
the layout in both connected tabs while grass and rocks re-dress locally.

## Feature status

From the [M12 runtime API contract](../architecture/m12-runtime-api.md), confirmed against the
code and tests on the milestone branch (deviations are Implementation notes in the contract).
Deferred parts follow contract §20.

| Feature | Status                                                                                                                                                                                                                                                               |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PROC-20 | Implemented (`ICriticalGenerator`, typed params, `AddCriticalGenerator<…>()`, the param resolver and Recipe source; `CriticalRegistryTests`, `CriticalParamResolverTests`, `CriticalRecipeSourceTests`)                                                              |
| PROC-25 | Implemented (integer math helpers `Fixed16`, `IntNoise`, `IntGeometry`, the determinism scan; `Fixed16Tests`, `IntNoiseTests`, `IntGeometryTests`, `DeterminismRulesTests`)                                                                                          |
| PROC-26 | Implemented (migration `0003_critical_cache.sql`, `CriticalDataRepository`, the version janitor; `CriticalCacheTests`, `CriticalDataRepositoryTests`, `MigrationRunnerTests`)                                                                                        |
| SRV-16  | Implemented for the Level's Chunk (`CriticalGenerationService`: background workers, in-flight sharing, priorities, timeout; `CriticalGenerationServiceTests`, `GenerationOptionsTests`); generation ahead of Players with M13                                        |
| QA-05   | Implemented (`critical-golden.json`, `CriticalGoldenTests`, `CriticalGoldenSetTests`; the CI `dotnet` matrix runs linux-x64 and `ubuntu-24.04-arm`)                                                                                                                  |
| PROC-21 | Implemented (`terrain@1`, 65 × 65 heights and materials per 64 m Chunk, ≤ 20 ms; `TerrainGeneratorTests`, `TerrainPerformanceTests`)                                                                                                                                 |
| PROC-22 | Implemented (`layout@1` rooms, corridors, doors and walls on a grid; `LayoutGeneratorTests`)                                                                                                                                                                         |
| PROC-24 | Implemented (`placements@1` spawns, resources and loot table ids, validated before caching; `PlacementsGeneratorTests`, `CriticalOutputValidatorTests`); `placements@1` keeps its own height sampler instead of `IntGeometry.SampleHeightMm` (contract §8.5)         |
| PROC-30 | Implemented (Gameplay Objects with type, transform, variant seed, proxy and loot table id; `PlacementsGeneratorTests`, `critical_fixture_test.ts`); loot table contents with M16                                                                                     |
| PROC-28 | Implemented (protocol v3 `CriticalData` with tagged millimetre payloads, the `criticalData()` DSL and Game codegen; `critical_fixture_test.ts`, `CriticalDataFixtureTests`, `RoomCriticalDeliveryTests`, `game_codegen_test.ts`)                                     |
| PROC-29 | Implemented (`CriticalParams` Live Preview with 300 ms debounce and authorization; `RoomCriticalPreviewTests`, `CriticalPreviewAuthorizationTests`, `realtime_critical_test.ts`, `critical.e2e.ts`)                                                                  |
| PROC-10 | Implemented (`terrainDressing@1` mesh, skirts and splat, critical input in `runRecipe`; `terrain_dressing_generator_test.ts`, `critical_recipe_input_test.ts`, `recipe_critical_test.ts`); dressed-terrain LODs with M13/M18                                         |
| PHY-21  | Implemented for the Level's Chunk (heightfield builder, `engine.criticalContent`; `critical_colliders_test.ts`, `critical_content_test.ts`, `critical.e2e.ts`, the template smoke's yard walk); streamed Chunks with M13                                             |
| PHY-23  | Implemented (box, sphere and capsule proxy colliders from Critical Data only, Kit colliders skipped; `critical_colliders_test.ts`, the `critical_content_test.ts` invariant-6 test, `critical.e2e.ts` and the template smoke's proxy ray)                            |
| EDT-11  | Implemented (the Generation section, catalog fetch, throttled live preview; `generation_rows_test.ts`, `generation_edits_test.ts`, `critical_preview_test.ts`, `critical_catalog_test.ts`); the section's UI has no browser test (`critical.e2e.ts` uses automation) |

## Dependencies

M09 (transport for delivery and live pushes), M11 (Recipes, seed derivation, terrain dressing primitives),
M06 (SQLite), M08 (editor inspector for Recipes).

## Risks / open questions

- Floating-point determinism across x64 and arm64: prefer integer or fixed-point noise; forbid
  `Math.Sin`-style APIs in Generators unless covered by golden tests.
- GitHub-hosted arm64 runner availability; fallback is a scheduled job or self-hosted runner.
- Critical Data size per Chunk (target <= 16 KB compressed) and quantization precision for heights.

## Related ADRs

[0017](../adr/0017-critical-server-cosmetic-client-generation.md), [0010](../adr/0010-schema-first-messagepack-protocol.md),
[0011](../adr/0011-sqlite-with-handwritten-repositories.md), [0016](../adr/0016-chunk-grid-streaming.md)
