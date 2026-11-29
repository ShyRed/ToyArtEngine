# M04 Assets, Levels and Animation

**Status:** done (CI green on PR #6; the open manual checks are listed under [Open issues](#open-issues)) · **Depends on:** [M03](m03-style-system.md) · **Features:** 32 · [Roadmap](README.md)

## Goal

Real content flows in: glTF meshes, textures and data assets are referenced by Asset ID, Levels and
Prefabs are JSON files that load, save and migrate, and skinned characters play blended animations
in the toy style.

The binding API contract for this milestone (every exported name, signature, document format, error
code and test) is [M04 runtime API contract](../architecture/m04-runtime-api.md); the
[M03](../architecture/m03-runtime-api.md), [M02](../architecture/m02-runtime-api.md) and
[M01](../architecture/m01-runtime-api.md) contracts stay binding where M04 does not change them.
Deviations found during implementation are recorded as "Implementation note" paragraphs in the
contract sections they touch.

## Why now

The editor (M08), the server's asset/project storage (M06) and every procedural milestone produce or
consume these formats. The serialization rules (schemas, `formatVersion`, migrations) must exist before
any data is persisted, and Levels are a single Chunk from day one so Open Worlds (M13) reuse the code.

## Scope

| Area               | Feature IDs                                                     | Notes                                                                                                                                   |
| ------------------ | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Registry and loads | AST-01, AST-02, AST-03, AST-04, AST-07, AST-10, AST-12          | Asset IDs, manifest, glTF (Meshopt/Draco), PNG/JPG/WebP/KTX2, data assets, ref counting, progress                                       |
| Tooling and safety | AST-08, AST-09, AST-13, AST-14, AST-16                          | `deno task assets:import`, hot reload, placeholder fallback, FBX/OBJ guidance, dependency graph                                         |
| Levels and Prefabs | WLD-01, WLD-02, WLD-03, WLD-04, WLD-05, WLD-14, WLD-15, CORE-12 | Level format, load/unload, Prefabs with overrides/variants, JSON + MessagePack, migrations, spawn points, persistence flags, stable IDs |
| One code path      | WLD-08, WLD-12                                                  | Chunk Keys and helpers; a Level is exactly one Chunk                                                                                    |
| Skeletal animation | REN-28, ANI-04, ANI-05, ANI-06, ANI-08, ANI-13                  | Skinned/morph rendering, `animator` Component, blend spaces + state machine, clip events, stop-motion stepping, morph tracks            |
| Agent-facing data  | DEV-09, DEV-14, DEV-15, DEV-16                                  | `toyart.inspect()`, `deno task catalog`, JSON Schemas, World state dump                                                                 |

## Deliverables

- `packages/assets` (Asset IDs, the registry, the Asset Manifest, Asset Sidecars, Data Documents with
  canonical JSON, canonical MessagePack and migrations, the Vite content plugin) and `packages/world`
  (Level and Prefab documents, Level loading with Tick holds, Level Scripts, Spawn Points, Level
  Portals, saving, hot apply, entity documents with Stable IDs, World Dumps, Chunk Keys).
- Core: Component serialization flags and versions, Component migrations with the leaf-path check,
  `uid` and `stableIds`, the document codec, `fieldsJsonSchema`, `TimeControl.hold`. Render: the
  `model` Component, the `mesh` and `texture` loaders, skinned hulls, the pose sampler, the checker
  toy block. Animation: `animator`, `animatorPose`, Animation Graphs, `animationEvent`, stepping.
- `deno task assets:import` / `assets:check` (WASM encoders through Deno, ADR 0046),
  `deno task assets:generate` (the procedural wind-up toys), `deno task catalog` and `deno task schemas`;
  generated JSON Schemas and the engine catalog under `schemas/` (path fixed here, ADR 0049); C#
  `ChunkKey` sharing `schemas/fixtures/chunk-keys.json`.
- One Project Definition per app (`apps/sandbox/toyart.project.ts`, `apps/demo/toyart.project.ts`).
- Sandbox Level `apps/sandbox/content/levels/assets-demo.level.json` (`level.assets-demo`,
  `?level=assetsDemo` or Digit8) with the imported skinned wind-up toy and Prefab props (a crate, a
  red variant with a nested gear, a crate stack with an override, a Draco crate, a KTX2 felt rug).
- The demo's M04 slice: the Tabletop and Shelf 1 as Level and Prefab JSON, the animated wind-up toy
  as the Player, wind-up mice ([demo-game.md](../demo-game.md#m04-additions-content-as-data)).

## Exit criteria

- The sandbox loads a Meshopt-compressed skinned glTF character by Asset ID and blends idle/walk/run by
  controller speed; toon material and outlines apply to the skinned mesh.
- Round-trip tests: Entity -> JSON -> Entity and Entity -> MessagePack -> Entity are deep-equal for every
  built-in Component; a `formatVersion` 1 fixture Level migrates to the current version without dropped fields.
- Nested Prefab with an instance override and a Prefab variant spawn correctly by name (tests).
- A missing Asset renders the checker toy block and logs a `TAE` error naming the Asset ID and Entity; an FBX
  file is rejected with conversion instructions.
- `deno task assets:import` converts PNG -> KTX2 and compresses GLB with Meshopt, writes SHA-256 hashes to
  the manifest, and a second run changes nothing.
- Editing a Level JSON on disk updates the running sandbox within 1 s without a page reload.
- Chunk Key helpers are tested for negative coordinates and positions beyond 1e7 m.

| Exit criterion                        | State (local Windows runs, see Verification record; CI pending)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Skinned glTF, blend, toon, outlines | Passed locally. Headless [`assets_demo_test.ts`](../../apps/sandbox/src/assets_demo_test.ts) loads `level.assets-demo` by ID and drives the Player at 0, 1, 3.5 and 6 m/s (weights, phase advance and phase sync match; graph in [`windup_toy_graph_test.ts`](../../packages/animation/src/animator/windup_toy_graph_test.ts)); [`model_instance_test.ts`](../../packages/render/src/backend/models/model_instance_test.ts) (Meshopt toy → three `SkinnedMesh` primitives on one `Skeleton`, `ToyMaterial`, skinned hulls); real WebGPU in Deno: [`skinned_hull_gpu_test.ts`](../../packages/render/src/backend/outline/skinned_hull_gpu_test.ts) (0 gaps at a 90° head roll and `squash` = 1) and [`morph_import_gpu_test.ts`](../../packages/render/src/backend/assets/morph_import_gpu_test.ts); browser: [`assets.e2e.ts`](../../apps/sandbox/e2e/assets.e2e.ts) step 1 (`models.skinned ≥ 1`, Player hull role on `low`, dark outline edge on the toy's silhouette, readability probe, Draco 192 kB glTF decoder fetched, KTX2 rug ready). |
| 2 JSON / MessagePack round trip, v1   | Passed locally: [`serialization_roundtrip_test.ts`](../../packages/engine/src/serialization_roundtrip_test.ts) (every registered built-in Component, `-0` included, equal `hashWorld` for `save` and `dump`); [`level_v1_to_v2_test.ts`](../../packages/world/src/level/level_v1_to_v2_test.ts) over [`level-v1.level.json`](../../packages/world/testdata/level-v1.level.json) (zero dropped leaves, TAE7204 for the broken-step variant, byte-equal to the committed migrated file, loads and spawns).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 3 Nested Prefab, override, variant    | Passed locally: [`prefab_spawn_test.ts`](../../packages/world/src/prefabs/prefab_spawn_test.ts) and the precedence table of [`resolve_prefab_test.ts`](../../packages/world/src/prefabs/resolve_prefab_test.ts); the sandbox content uses all three (`prefab.toy-crate-red` variant with a nested `prefab.gear`, `prefab.crate-stack` with an override).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 4 Placeholder + TAE, FBX rejected     | Passed locally: [`model_sync_test.ts`](../../packages/render/src/backend/models/model_sync_test.ts) (checker toy block, TAE7004 with `assetId` and `uid`, once over 10 Frames); [`assets.e2e.ts`](../../apps/sandbox/e2e/assets.e2e.ts) step 2 (`models.placeholders === 1`, exactly TAE7004 and the registry's TAE7001, both naming `mesh.prop-new`); [`import_test.ts`](../../tools/assets/import_test.ts) (an `.fbx` fixture reports TAE7010 with glTF export steps), [`import_validity_test.ts`](../../tools/assets/import_validity_test.ts) (the CLI exits 1 with TAE7010 on stderr) and [`unsupported_formats_test.ts`](../../packages/assets/src/unsupported_formats_test.ts).                                                                                                                                                                                                                                                                                                                                                           |
| 5 Import: KTX2, Meshopt, hashes, idem | Passed locally: [`import_test.ts`](../../tools/assets/import_test.ts) (first run creates the sidecars, PNG → ETC1S KTX2 with 7 levels, GLB with `EXT_meshopt_compression` and `KHR_mesh_quantization`, every manifest hash matches its file's digest, second run changes no byte); `deno task assets:check` clean for both projects (sandbox 13 Assets, demo 15) and `deno task assets:generate --check` clean on Windows. CI runs both on Linux (byte identity across OSes not yet proven, see Risks).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 6 Hot reload < 1 s, no page reload    | Passed locally: [`assets.e2e.ts`](../../apps/sandbox/e2e/assets.e2e.ts) step 4 (rewrites the git-ignored `e2e-hot` Level moving `crate-a` by 2 m; new position seen, `appliedAt − writeTime < 1000` ms, unchanged `window.__loadId`); diff rules in [`hot_apply_test.ts`](../../packages/world/src/level/hot_apply_test.ts).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 7 Chunk Keys, negative, > 1e7 m       | Passed locally: [`chunk_key_test.ts`](../../packages/world/src/chunks/chunk_key_test.ts) and [`ChunkKeyTests.cs`](../../server/tests/ToyArtEngine.Server.Tests/World/ChunkKeyTests.cs), both over [`chunk-keys.json`](../../schemas/fixtures/chunk-keys.json) (negative keys, ±1e7, ±1e9, out of range, `-0`, ids and string round trips).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

## Demo

Drop a new GLB into the sandbox content folder, run the import task and see it appear in the running
Level; walk the animated character between Prefab props; dump the World state from the console.

How to run it: `deno task dev`, open `http://localhost:5173/?level=assetsDemo` (or press Digit8),
walk the wind-up toy (WASD) between the crates. The pedestal at (0, 0, −4) shows the checker toy block
and logs TAE7004 for `mesh.prop-new`; copy any valid GLB to `apps/sandbox/content/source/prop-new.glb`,
run `deno task assets:import` and the pedestal swaps to the model without a page reload. In the
browser console: `toyart.inspect("player")`, `toyart.query("animator")`, `toyart.dumpWorld()`,
`toyart.assets()`. The GLB-drop step is not automated (it would rewrite the committed manifest); its
halves are covered by `import_test.ts` and `asset_registry_test.ts` + `model_sync_test.ts`, and a
manual run of the full demo is recorded in the M04 PR.

## Dependencies

M03 (toon material and outlines for skinned meshes, Style Presets as data assets).

## Risks / open questions

- **Encoder decision (resolved, ADR 0046):** WASM encoders through Deno, no native binaries:
  `@gltf-transform/core` and `/extensions` 4.5.1, `meshoptimizer` 1.3.0, `ktx2-encoder` 0.6.0,
  `ktx-parse` 1.1.0, `draco3dgltf` 1.5.9. `@gltf-transform/functions` would load the native `sharp`
  at import time, so its five geometry transforms are vendored (MIT) in
  `tools/assets/vendor/gltf_transform/`; the byte-equivalence run against the npm package gave
  identical GLBs for every generated mesh. Recorded in `packages/assets/README.md`.
- **Cross-OS byte identity** of the committed import output is measured on Windows only. CI runs
  `deno task assets:check` and `deno task assets:generate --check` on Linux; if bytes differ, compare
  decoded content instead (contract §19.3).
- **Decoders under Vite (resolved):** Draco (three's glTF-only decoder, 192.4 kB wasm through
  `DRACO_GLTF_CONFIG`), KTX2 and Meshopt load lazily behind dynamic imports; `check:bundle` verifies no
  loader addon is in an eager chunk. The entry chunk still grows beyond the 45 kB budget (Open issues).
- **Migration discipline:** every Component schema change needs a version bump, a migration and a
  fixture (CONTRIBUTING.md "Changing persisted data"); QA-09 runs every past fixture from M06.
- Gradient-band 2D blending has no reference implementation in the repo; vectors pin it, and the
  shipped graphs use only `blend1d`.

## Feature status

| Feature                        | Status                                                                                                                                                                                                                                                      |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AST-01, AST-02                 | Implemented (type-prefixed Asset IDs, committed Asset Sidecars, aliases and `formerIds`, one canonical Asset Manifest per Content Folder; ADR 0045)                                                                                                         |
| AST-03, AST-04                 | Implemented (render's lazy `mesh` loader with Meshopt and three's glTF-only Draco decoder, morph de-interleave; `texture` loader with KTX2 `detectSupport`, PNG, JPG, WebP); the importer converts PNG only                                                 |
| AST-07                         | Implemented (`defineDocumentFormat`, `loadDocument`, the built-in document loader; ADR 0042); Style Presets stay code-imported JSON (ADR 0039)                                                                                                              |
| AST-08                         | Implemented (`deno task assets:import`, `assets:check`, `--migrate`, cross-document check TAE7108; WASM encoders, ADR 0046); thumbnails (M08) and audio loudness (M14) deferred                                                                             |
| AST-09                         | Implemented for content files (`toyartContentPlugin`, documents applied by Stable ID at a Tick boundary, meshes and textures reload in place); code keeps Vite HMR / full reload, the state-preserving restart is deferred to M08, server-side edits to M06 |
| AST-10, AST-12                 | Implemented (ref-counted handles and groups, end-of-Frame disposal, budgets with TAE7008, `LoadProgress`; the lease-leak reload check in `assets.e2e.ts`)                                                                                                   |
| AST-13, AST-14                 | Implemented (checker toy block, loading blob shadow, TAE7004; TAE7010 with conversion steps at import and registration); the missing-asset beep is deferred to M14                                                                                          |
| AST-16                         | Implemented (`deps`, `links`, `dependencies`, `usages`)                                                                                                                                                                                                     |
| WLD-01, WLD-02                 | Implemented (`level` v2, loading by code, document or Asset ID with Tick holds, `stepAsync`, `levelDocumentFromWorld`, a changed variant tag saved in its short form; ADR 0050)                                                                             |
| WLD-03                         | Implemented (instances, `$overrides`, variants with `$add`, nesting ≤ 8, `renamed`, missing-Prefab placeholders, `spawnPrefab`; ADR 0044)                                                                                                                   |
| WLD-04, WLD-05                 | Implemented (document codec, three purposes, canonical JSON and MessagePack with committed vectors, document and Component migrations, complete `componentVersions`, leaf-path check; ADR 0042)                                                             |
| WLD-08, WLD-12                 | Implemented (Chunk Key math shared with C#, a Level is one Chunk by its `chunk` field; ADR 0048)                                                                                                                                                            |
| WLD-14                         | Implemented (`spawnPoint`, `atSpawnPoint`, `levelPortal` with cut and Tick-counted fade); seamless Open World transitions are M13                                                                                                                           |
| WLD-15                         | Implemented (`persistence { save, replicate, editorOnly }`, Component `authored`/`persist`, field `runtime`); `replicate` is carried for M09                                                                                                                |
| CORE-12                        | Implemented (`uid`, `stableIds`, string references, two-pass spawn; code-spawned Entities have no `uid`, so the M02 recordings replay unchanged; ADR 0043)                                                                                                  |
| REN-28                         | Implemented (`model`, toy materials by family and Palette Slot, `toyBindPosition`, skinned hulls, pose sampler over every primitive)                                                                                                                        |
| ANI-04, ANI-05, ANI-06, ANI-13 | Implemented (`animator`, `animatorPose`, Animation Graphs with layers, masks, `blend1d`/`blend2d`, Native Speed, transitions, clip events, blink and morph tracks; ADR 0047)                                                                                |
| ANI-08                         | Implemented (`AnimationFeel.steppingFps`, `animator.steppingFps`, `holdTransform`); the demo's mice run on twos                                                                                                                                             |
| DEV-09, DEV-16                 | Implemented (`toyart.inspect`, `query`, `dumpWorld`, `assets`, `loadLevel`, `level`, `lastHotReload`; `window.toyart`; `worldDump` with non-finite strings in `dump`)                                                                                       |
| DEV-14, DEV-15                 | Implemented (`schemas/engine-catalog.json`, `deno task catalog`; document, Component and per-project schemas under `schemas/` and `content/schemas/`, checked by `codegen:check`; ADR 0049); Recipe schemas wait for M11                                    |

## Verification record

Local runs on the branch, 2026-11-28 (Windows 11, real WebGPU in Deno, Playwright SwiftShader), after
the integration fixes:

| Command                                                       | Result                                                                                                                                                       |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `TOYART_E2E=1 deno task verify`                               | passed in 9 min 9 s (every row below except pack, bench, catalog and the dev servers)                                                                        |
| `deno task test`                                              | 2186 passed, 0 failed, 31 ignored (the allocation gates, run by `test:alloc`; GPU tests ran), 1 min 54 s                                                     |
| `deno task test:alloc`                                        | 30 passed, five runs in a row (M04 gates: animator, pose sampler, `stableIds.get`, Chunk Keys)                                                               |
| `deno task fmt:check`, `lint`, `check`                        | clean                                                                                                                                                        |
| `deno task codegen:check`, `deno task catalog`                | clean (protocol, 53 JSON Schemas, engine catalog up to date)                                                                                                 |
| `deno task assets:check`, `deno task assets:generate --check` | clean (sandbox 13 Assets, demo 15); `deno task assets:import` twice: the second run changes no file                                                          |
| `deno task build`, `deno task check:bundle`                   | passed, with the entry-chunk growth warning below                                                                                                            |
| `TOYART_E2E=1 deno task e2e`                                  | 12 passed, 1 ignored (WebGPU hello: no adapter in SwiftShader), 6 min 28 s; `assets.e2e.ts` 10 s, every visual case matches its baseline, `demo.e2e.ts` 23 s |
| `dotnet format --verify-no-changes`, `build`, `test`          | clean; 42 tests passed (`ChunkKeyTests` included)                                                                                                            |
| `dotnet pack -c Release -o artifacts/packages`                | 4 packages                                                                                                                                                   |
| `deno task bench`                                             | runs (now with `--allow-read` for the fixture GLBs and documents); numbers below                                                                             |
| Dev servers                                                   | `deno task dev` and `deno task dev:demo` serve the page and `main.ts`; a Level file edit on disk reached the running sandbox page in about 60 ms             |

Benches (contract §17.5; `deno task bench`, same machine):

| Measure                                                      | Budget             | Measured (avg)                    |
| ------------------------------------------------------------ | ------------------ | --------------------------------- |
| `animation.animator`, 100 animated Entities                  | ≤ 0.25 ms per Tick | 13.5 µs per `step(1)`             |
| Pose sampling, toy with 3 primitives, 6 rows                 | ≤ 8 µs per Entity  | 3.6 µs                            |
| Level resolve + spawn, 200 entries incl. 40 Prefab instances | ≤ 12 ms            | 6.3 ms                            |
| `loadDocument` of a 200-Entity Level                         | ≤ 8 ms             | 0.84 ms (2.6 ms migrated from v1) |
| `encodeDocumentBinary` / decode, 200 Entities                | ≤ 1 ms each        | 0.64 ms / 0.65 ms                 |
| `dumpWorld`, 300 Entities                                    | ≤ 2 ms             | 1.4 ms                            |
| Hot apply of a one-Component change, 200-Entity Level        | ≤ 3 ms             | 1.3 ms                            |
| Entry chunk growth (gzip)                                    | ≤ 45 kB            | +71.2 kB sandbox, +68.9 kB demo   |

CI (to be filled in from the M04 PR's first green run): job durations (every job has
`timeout-minutes: 10`; a job above 8 min is split before merge), `deno install --frozen` on the Linux
image and on Windows, and the Linux `assets:check` / `assets:generate --check` byte-identity result.

## Open issues

1. **Entry chunk growth over budget:** `check:bundle` reports the eager gzip bytes +69.8 kB (sandbox)
   and +67.6 kB (demo) over the M03 builds, against the 45 kB budget of contract §17.5 (a warning).
   The review fixes moved the Animation Graph JSON Schema builder out of the eager chunk (about
   2 kB) and made `check:bundle` fail above a measured cap of 75 kB, so the growth cannot creep
   (contract §17.5 implementation note). By area: world 56 kB, assets 41 kB, animator 35 kB, render additions 32 kB, core 15 kB,
   `@msgpack/msgpack` 14 kB (raw). Follow-up: lazy-load the document and Level code paths that a Game
   without documents never runs.
2. **CI facts (PR #6, all green):** `assets:check` and `assets:generate --check` pass on the Linux
   runner, so the committed import output is byte-identical there; `deno install --frozen` passes in
   every job; the longest job took 3m49s (E2E visual-3), the Deno job 3m14s, the new assets shard
   1m04s.
3. **Manual checks still open:** dropping a self-made GLB into a content folder and importing it,
   animation feel with a gamepad, and the readability of the mouse enemy on the Tabletop wood.

Fixed during integration (each with a test): a Level save writes a changed variant tag in its short
form (`save_diff_test.ts`; `demo_levels_save_test.ts` now compares the Tabletop byte for byte); hot
apply overwrites a changed `transform` in place, so physics Entities never log TAE6103
(`hot_apply_test.ts`); the sandbox `prefab.windup-toy` turns its model by 180° and faces its walking
direction (`assets_demo_facing_test.ts`); the importer keeps UVs that no glTF material references
(`IMPORTER_VERSION` 2, `import_mesh_test.ts`), so the felt rug samples its KTX2 map; felt tuft
geometry carries `toyBindPosition` for its `solid` material (`tuft_meshes_test.ts`); the apps' Vite
tasks use `--configLoader native`, which silences "Could not resolve '@toyart/engine/vite'".

## Related ADRs

[0042](../adr/0042-data-documents-canonical-json-and-migrations.md),
[0043](../adr/0043-stable-entity-ids-and-document-references.md),
[0044](../adr/0044-prefab-instances-overrides-variants-and-nesting.md),
[0045](../adr/0045-asset-ids-sidecars-projects-and-a-three-free-registry.md),
[0046](../adr/0046-wasm-import-toolchain-with-committed-outputs.md),
[0047](../adr/0047-skeletal-animation-as-visual-tick-data.md),
[0048](../adr/0048-levels-are-one-chunk-document.md),
[0049](../adr/0049-generated-json-schemas-and-the-engine-catalog.md),
[0050](../adr/0050-tick-holds-for-asynchronous-level-loads.md);
earlier: [0006](../adr/0006-code-first-authoring-with-json-assets.md),
[0018](../adr/0018-asset-formats-and-3d-first-representation.md),
[0005](../adr/0005-in-house-data-first-ecs.md), [0015](../adr/0015-float64-positions-and-floating-origin.md),
[0016](../adr/0016-chunk-grid-streaming.md), [0039](../adr/0039-style-presets-as-json-assets.md),
[0040](../adr/0040-feel-as-derived-visual-tick-data.md). Spec: `docs/art-style/asset-authoring.md`.
