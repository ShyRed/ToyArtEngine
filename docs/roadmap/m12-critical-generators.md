# M12 Critical Generators

**Status:** done · **Depends on:** [M09](m09-protocol-and-rooms.md), [M11](m11-procedural-building-blocks.md) · **Features:** 15 · [Roadmap](README.md)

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

- C# Critical Generator framework in `ToyArtEngine.Server.Generation.Critical`: `ICriticalGenerator`
  with typed params and `AddCriticalGenerator<T>()`, the integer math helpers `Fixed16`, `IntNoise`
  and `IntGeometry`, `CriticalPayload` and `CriticalDataFormats`, the public `CriticalGoldenSet`, the
  SQLite cache (`0003_critical_cache.sql`) with its version janitor, `CriticalGenerationService` on
  background workers (options `ToyArt:Generation`), the output validator and wire limits, and
  `GET /api/critical-generators`.
- Built-in Critical Generators `terrain@1` (65 × 65 heights and materials per Chunk), `layout@1`
  (rooms, corridors, doors, walls) and `placements@1` (spawn points and Gameplay Objects with
  proxies), with golden hashes in `server/tests/.../Generation/Golden/critical-golden.json` checked
  on win-x64, linux-x64 and linux-arm64.
- Protocol v3: `CriticalData`, `CriticalUnavailable`, `CriticalParams`, `CriticalParamsResult`, the
  `TerrainData`, `LayoutData` and `PlacementData` payloads and the `criticalData()` DSL for Games.
- Rooms: Critical Data generated before the first Tick and delivered after `RoomJoined` and
  `LevelStart` (and again after a resume), `spawnPoint` spawns, Live Preview through `CriticalParams`
  with a 300 ms debounce and editor rights, and `ICriticalWorld` for Rule Handlers.
- Level format v4 with `settings.recipe` (identity migration and fixture).
- Client: decoded types and the `criticalData` Resource in `@toyart/core`, lazily loaded decoding in
  `@toyart/net`, `terrainDressing@1` and critical input to `runRecipe` in `@toyart/procgen`,
  heightfield and proxy collider builders in `@toyart/physics`, `engine.criticalContent` with the
  ground hold, `game.critical`, `__toyart.critical` automation and a Critical Data row in the F2
  Network panel.
- Editor: the Generation section in Level settings with the critical catalog and throttled Live
  Preview.
- Template: the generated `yard` Level, walked and ray-checked by `deno task template:smoke`; sandbox
  content and the `critical` e2e shard; the CI `dotnet` matrix on `ubuntu-24.04-arm`.
- ADRs 0082-0085 and the [M12 runtime API contract](../architecture/m12-runtime-api.md).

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
| PROC-24 | Implemented (`placements@1` spawns, resources and loot table ids, validated before caching; `PlacementsGeneratorTests`, `CriticalOutputValidatorTests`)                                                                                                              |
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

## Verification record

Local runs at the final state after review fixes (Windows 11, Deno 2.9.5, .NET SDK 11.0.100,
Playwright Chromium with SwiftShader).

| Command                                        | Result                                                                                                                                                                                                                                                              |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TOYART_E2E=1 deno task verify`                | Pass: format check, lint, check, 4,046 TS tests, `test:alloc`, `codegen:check`, assets checks, `procgen:preview --all`, build, `check:bundle`, 25 e2e files (10m1s); C# format check, build, 1,142 tests                                                            |
| `deno task check:bundle`                       | Pass: eager chunks +25.3 kB (sandbox) and +24.0 kB (demo) gzip since M05, under the 28 kB cap raised in M12                                                                                                                                                         |
| `dotnet pack -c Release -o artifacts/packages` | Passed (`ToyArtEngine.Server`, `.Protocol`, `.Client`, template)                                                                                                                                                                                                    |
| `deno task template:smoke --mode run`          | Passed in 73 s, all 9 steps, including the walk and proxy ray on the generated `level.yard`                                                                                                                                                                         |
| Browser check                                  | Through `deno task dev`: `level.critical-yard` gets revision 1 of `yard.sample` (17 Gameplay Objects, 56 colliders from Critical Data, the Player Character on the layout floor); the demo reaches its title Screen through `deno task dev:demo`; no console errors |
| `deno task template:smoke --mode aot`          | Not run locally (no Visual Studio C++ tools); left to the CI `template-aot` job                                                                                                                                                                                     |

### Exit criteria and their tests

| Exit criterion                                                       | Tests                                                                                                                          |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Golden hashes per Generator, version and seed on x64 and arm64       | `CriticalGoldenTests`, `CriticalGoldenSetTests` (update mode refuses to change an existing version's hash); CI `dotnet` matrix |
| One 65 × 65 terrain Chunk in at most 20 ms                           | `TerrainPerformanceTests` (median of 9 runs after 3 warm-ups)                                                                  |
| Second request from the cache; a version bump drops only its rows    | `CriticalCacheTests`, `CriticalDataRepositoryTests`                                                                            |
| Template Level playable on server terrain and proxies only           | `template:smoke` yard check (walk, feet on terrain, proxy ray), `critical.e2e.ts`, `critical_content_test.ts` invariant 6      |
| Terrain change on all clients within 1 s; cosmetic change local only | `critical.e2e.ts` (two pages in one Room), `RoomCriticalPreviewTests`, `critical_preview_test.ts`                              |
| No Critical Generator logic in `packages/`                           | `tools/toolchain/critical_boundary_test.ts` against `schemas/critical-generators.json`                                         |

## Open issues

- The eager chunks grew to +25.3 kB (sandbox) and +24.0 kB (demo) gzip since M05; the cap is now
  28 kB. Moving code behind `import()` saved little because of Rolldown's chunk overhead; the next
  milestone that adds startup code needs a smaller generated protocol or a budget decision.
- `CriticalData` carries no world seed: after one member rerolls the Level Recipe seed in a Live
  Preview, the other members dress cosmetic steps with their own document seed until they load the
  saved Level (contract §13.7). Closing it needs an appended field on message 31.
- `spawnPoint` spawns lift the capsule by half the `ToyArt:Generation:SpawnCharacterHeight` option
  (default 1.0 m), because the server does not know the Player Character's Prefab.
- The Generation section's UI has no browser test; exit criterion 5 drives the preview through
  `__toyart.critical` automation.
- The 20 ms terrain gate and the arm64 golden hashes run only in CI; `template:smoke --mode aot` is
  left to the CI `template-aot` job (no C++ toolchain on the Windows machine).
- A Live Preview lives only in its Room; another Room of the same Level sees it once saved
  (ADR 0084).

## Risks / open questions

- Floating-point determinism across x64 and arm64: prefer integer or fixed-point noise; forbid
  `Math.Sin`-style APIs in Generators unless covered by golden tests.
- GitHub-hosted arm64 runner availability; fallback is a scheduled job or self-hosted runner.
- Critical Data size per Chunk (target <= 16 KB compressed) and quantization precision for heights.

## Related ADRs

[0017](../adr/0017-critical-server-cosmetic-client-generation.md), [0010](../adr/0010-schema-first-messagepack-protocol.md),
[0011](../adr/0011-sqlite-with-handwritten-repositories.md), [0016](../adr/0016-chunk-grid-streaming.md)
