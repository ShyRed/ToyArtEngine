# M13 implementation notes: stream E (render and procgen)

Deviations from and additions to [the M13 contract](../m13-runtime-api.md) made by stream E.
Folded into the contract's "Implementation notes" at integration.

## Large-coordinate shading (§6.4)

- Implementation note (E): `periodic.ts` exports `periodicNoise(tsl, position, frequency, offset?)`,
  `periodicFractalNoise(tsl, position, frequency, octaves, { lacunarity, gain, offset })`,
  `periodicPhase(tsl, position, wavelength)`, plus `periodicPhaseOfCycles` (the wave count per
  tile as a node, for Component-driven wavelengths such as water's), `periodicPosition` (x and z
  wrapped into 0..1024, for cell patterns that divide the tile) and the CPU-side rounding helpers
  `periodicFrequency` / `periodicWavelength`. Frequencies are JS numbers (rounded at graph build).
  `periodicNoise` is value noise over `mx_cell_noise_float` with wrapped lattice x and z, not
  MaterialX Perlin noise; its CPU twin is `periodic_reference.ts`.
- Implementation note (E): only two places sampled render-space positions: felt's broad
  variation (`fuzz.ts`, via `DetailContext.worldPosition`) and the placeholder checker. Every
  other detail recipe samples object-space positions, which a Recenter never changes. Wind sway
  (`generated_vertex.ts`) and the tuft stage (`tuft_vertex.ts`) take their phases from per-instance
  attributes and never sample `positionWorld`, so they needed no change; the scan test covers them.
  Felt's broad variation now looks slightly different (value noise instead of Perlin); QA-04
  baselines of felt surfaces may need re-acceptance at integration.
- Implementation note (E): the scan's allowlist is rule-based rather than per file: a line that
  passes `positionWorld` to a `periodic*` helper, reads only `positionWorld.y` (fog), takes a
  screen-space derivative (edge highlight) or declares the type is allowed; three named file
  entries cover toy_material's hand-over to detail recipes and destructuring, and the recording
  stand-in's node list. Detail recipes may read `context.worldPosition` only inside a periodic
  helper call.

## Generated mesh LOD and low detail (§10.2, §8.3)

- Implementation note (E): there is no `GeneratorContext`; Generators get `input`. "context.lod"
  is `RecipeInput.lod?: MeshLod` (`0 | 1 | 2`, exported from `@toyart/procgen`), and
  `RecipeInput.detail?: "full" | "low"` drives the low-detail run. `runRecipe` passes `lod` to
  every Generator, placed Recipes included; mesh keys of lod 1 and 2 end in `@lod<n>`
  (`meshKeyOf(recipe, seed, lod)`). Lod 0 output is unchanged, so no Generator Version bump.
- Implementation note (E): `plant` lod: radial segments 60 % (lod 1) / 50 % (lod 2), one bevel
  segment, canopy blobs one subdivision fewer per level; `rock`: one blob subdivision fewer per
  level; `terrainDressing`: stride ≥ 2 at lod 1 and the stride that leaves 17 samples per side at
  lod 2 (4 for 65 samples, 1 for a 17-sample summary), `dressingStep()` in `@toyart/procgen/generators`.
- Implementation note (E): pre-existing gap fixed: M12 put a placeless step's mesh (the
  `terrainDressing` step of a Level Recipe) only into `RecipeOutput.data`, which render never draws.
  `runRecipe` now also adds a cosmetic mesh step with no `place` as one instance at the origin,
  mesh key `<recipe>/<step id>#<step seed>` (the data entry stays). Without this, low-detail Chunks
  would draw nothing.
- Implementation note (E): `detail: "low"` skips every step whose Generator is not
  `terrainDressing` (critical steps included, since their outputs come in `input.critical`); a
  single-Generator Recipe of another Generator gives an empty output.

## Chunk LOD draw (§10.2, WLD-10)

- Implementation note (E): the field the engine sets is `criticalInput.lod` (integer 0..2,
  default 0), added to `criticalInput` version 2 without a version bump: v2 is new in M13 and the
  Component is runtime only (never saved). Stream D sets `lod: 1` on the Recipe Entity of a
  render-ring Chunk at distance ≥ 2 from the ring centre and `detail: "low"` on low-detail Chunks
  (lod is then always 2). `deno task codegen` regenerated `criticalInput.schema.json` and
  `world-dump.schema.json`.
- Implementation note (E): `recipe_content.ts` runs lod ≥ 1 Chunks with `input.lod` and keeps half
  their decor (`CHUNK_LOD_DECOR_SCALE` = 0.5 in `recipe_placements.ts`: instances with rank < 0.5,
  ranks stretched to 0..1, so the Quality density thins the rest). Low-detail jobs read the
  `chunkSummaries` Resource (structural `ChunkSummaryView`, render does not import `@toyart/net`)
  and put the summary terrain under the Recipe's first critical `terrain` step id
  (`lowDetailTerrainStep`); without a summary they use the full Critical Data. The summary's
  revision and edit seq are part of the signature, so a new summary regenerates.
- Implementation note (E): render reads terrain from `criticalData` / `chunkSummaries` only; it
  does not apply Edit Layer terrain deltas itself (`EditLayerStore.editedTerrain`). Stream D's
  `rebuild` unit must bump `criticalInput.revision` (or feed edited terrain) for sculpted terrain
  to re-dress.

## Imported mesh LOD (§10.2, REN-19)

- Implementation note (E): selection is per model instance (one bounding sphere from the slot's
  model bounds), not per node; every LOD group of the instance switches together. The fraction is
  `radius · projection[5] / distance`, multiplied by `drawDistanceScale`; hysteresis ±10 % around
  `LOD_SCREEN_FRACTIONS = [0.25, 0.1]` (`src/lod/lod_selection.ts`). A missing level falls back to
  the next finer one; a `_LOD` node without a base sibling stays an ordinary node. The importer is
  unchanged (gltf-transform `dedup`/`prune` keep named nodes), so there is no
  `packages/assets/src/import/**` change.
- Implementation note (E): hook outside `src/lod/`: `BrowserRenderBackend.cull()` calls
  `updateModelLods` after culling; `ModelInstance` gains `lod` (`model_instance.ts`).

## Water (§10.1, REN-17)

- Implementation note (E): files `src/water/water_params.ts` (constants, CPU references),
  `water_material.ts` (TSL graph on a `MeshBasicNodeMaterial`: unlit, transparent, depth write
  off) and `water_renderer.ts` (`WaterRenderer`). Hook: `BrowserRenderBackend` creates it after
  `startBackendParts`, updates it in `cull()` (after the camera is placed) and disposes it.
  Water depth is measured along the view ray from `viewportDepthTexture` (not vertically). The
  sky reflection mixes the sky's horizon colour by a cubic Fresnel. The grid has one cell per 2 m,
  at most 256 per side. Only verified with stand-ins (no GPU in this stream); the WebGPU look and
  the recompile guard (a material per water Entity, built when it spawns) need a check at
  integration.

## Generation Pool timing (§8.6)

- Implementation note (E): `GenerationPool.jobMs: { last, max, jobs }` (live view) and
  `resetJobMs()`; workers send `ms` with every reply (`performance.now()` around the job in the
  worker), inline jobs use the pool's `now` option (default `performance.now`). Failed jobs are
  timed, cancelled ones are not. Engine edit: `GenerationStats.jobMs` in
  `packages/engine/src/generation/generation_facade.ts` (zero until the pool starts), with its two
  tests updated.

## Files outside stream E

- `packages/engine/src/generation/generation_facade.ts` (+ `generation_facade_test.ts`,
  `generated_content_seam_test.ts`): `stats().jobMs`.
- `packages/engine/src/critical/critical_content_test.ts`: one assertion gains `lod: 0`.
- `packages/render/src/backend/browser_render_backend.ts`: LOD and water hooks (listed above).
