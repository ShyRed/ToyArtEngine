# @toyart/procgen

COSMETIC procedural generators that run on the client (often in Web Workers), seeded from critical data.

Status: M15. The Generator contract (PROC-01), the seed hierarchy (PROC-03), Recipes and Generator
Presets (PROC-02, PROC-16), the Generation Pool (PROC-04), generated meshes (PROC-05), the mesh and
decor Generators (PROC-06–PROC-09, PROC-11), variation helpers (PROC-15) and GLB bakes (PROC-17)
ship; M14 adds the SFX synth (PROC-13) and M15 the procedural music sequencer and the Toy
Instruments (PROC-14). M21 adds Mesh Detail (PROC-34), the Texture Bake specs and the Generation
Cache (PROC-33), the Nature Recipes v2 (PROC-36), the Toy Figure Generator (PROC-35) and the Grass
Field density helpers ([m21-runtime-api.md](../../docs/architecture/m21-runtime-api.md) §10, §11,
§12, §14, §15; guide [docs/procedural-art.md](../../docs/procedural-art.md)). Binding contracts:
[m15-runtime-api.md §6–§8](../../docs/architecture/m15-runtime-api.md),
[m14-runtime-api.md §9](../../docs/architecture/m14-runtime-api.md),
[m11-runtime-api.md](../../docs/architecture/m11-runtime-api.md) and
[m03-runtime-api.md §5](../../docs/architecture/m03-runtime-api.md).

## Entries: startup API and generation code

The package has five entries, so a Game's eager chunks carry only what it needs when it is created
(the production bundle check caps their growth, M06 §16.4):

| Entry                        | Loaded                      | What                                                                                                                                                                                                                                                                                                                        |
| ---------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@toyart/procgen`            | eagerly (startup API)       | `createProcgenPlugin`, the Resources (`generators`, `recipes`, `generationPool`; `recipesOf`, `generationPoolOf`), `loadGenerators`, `generatorsLoaded`, `defineGenerator`, `createGeneratorRegistry`, `createRecipeLibrary`, the `recipe` and `kitGrid` Components, Kit Piece kinds, the seed hierarchy and every type     |
| `@toyart/procgen/generators` | on demand (generation code) | the shipped Generators, meshes (`MeshBuilder`, primitives, operations, shading, hashing), `SHIPPED_RECIPES`, Recipe validation (`recipeFormat`), `resolveRecipe`, `runRecipe`, `overridesOf`, variation, auto-tiling, the grammar, the Generation Pool, GLB bakes, `installGenerators` and the full `procgenErrors` catalog |
| `@toyart/procgen/worker`     | in the module worker        | `serveGenerationWorker` (a Game's own worker entry)                                                                                                                                                                                                                                                                         |
| `@toyart/procgen/sfx`        | on demand (SFX synth)       | `validateSfxPreset`, `renderSfx`, `sfxLength`, `sfxVariantSeed`, `hashSamples`, `SHIPPED_SFX_PRESETS`, `sfxErrors` (TAE7950), the SFX constants and the DSP building blocks                                                                                                                                                 |
| `@toyart/procgen/music`      | on demand (music)           | `generateSong`, `hashSongNotes`, `musicAreaSeed`, `validateMusicStyle`/`validateToyInstrument`/`validateMusicScore` (TAE7960–7962), `SHIPPED_MUSIC_STYLES`, `TOY_INSTRUMENTS`, `DRUM_PIECES`, the General MIDI tables and the theory helpers                                                                                |

- The Plugin's Resources start with the Game's own Generators and an empty Recipe library.
  `loadGenerators(world)` imports the generation code once per World (`import()`) and installs it:
  the shipped Generators in `generators`, the shipped Generator Presets in `recipes` (origin
  `"engine"`), the `recipe` document format, and the pool `generationPool.get()` creates (before it,
  `get()` throws TAE7915). The Plugin's `load` runs it, so a Game's `start()` has it before the first
  Level; the engine loads its Kit Grid collider and Project Recipe code the same way.
- Engine code never imports `@toyart/procgen/generators` statically from a module in the eager
  graph: render's backend, the editor, the worker and the engine's generation code are themselves
  loaded lazily. Tests and tools that build a World without `start()` call
  `installGenerators(world)` (synchronous, from the generators entry) or await `loadGenerators`.
- A Game's own Generator named like a shipped one throws TAE7903 when the Plugin is created, before
  the generation code is loaded.
- The startup errors (TAE7901–TAE7903, TAE7905, TAE7906, TAE7915, TAE7916) have their own small catalog
  inside the package; `procgenErrors` from `@toyart/procgen/generators` holds every TAE79xx code.

## Generator contract (PROC-01)

```ts
const pebbleRing = defineGenerator({
  name: "pebbleRing", // camelCase, unique per registry
  version: 1, // Generator Version: bump whenever the output for the same inputs changes
  doc: "Pebble positions on a ring.",
  output: "data", // "mesh" (a GeneratedMesh), "points" (ScatterPoints) or "data" (default)
  params: { count: field.integer({ default: 12, min: 3, max: 64 }) },
  run(seed, { count }) {
    const random = new SeededRandom(seed); // the only source of randomness
    return Array.from({ length: count }, () => random.range(0, Math.PI * 2));
  },
});
const game = createGame({ headless: true, generators: [pebbleRing] });
game.generators.run("pebbleRing", deriveSeed(42, "pebbles"), { count: 8 }); // a Game's own: at once
await game.start(); // the shipped Generators and Generator Presets arrive with the generation code
```

- A Generator is pure: no `Math.random`, `Date`, `performance.now`, globals or I/O. The same
  `(seed, params, input)` gives byte-identical output within one build, inline or in a worker.
- `GeneratorRegistry.run` validates the params against the schema (core `field.*`), fills defaults
  and lists every problem in one TAE7902. `list()` rows carry `output`.
- `recipeParams` names string params whose value is a Recipe name; the runner resolves each and
  passes it in `input.recipes` (`building` → its Kit Set).
- A Generator with `output: "mesh"` returns a `GeneratedMesh` that passes `validateGeneratedMesh`.
- Errors: TAE7901 unknown Generator (did-you-mean), TAE7902 invalid definition or params, TAE7903
  duplicate name, TAE7915 generation code not loaded yet.

## Seeds and variation (PROC-03, PROC-15)

`chunkSeed(worldSeed, chunk)` → `generatorSeed` → `objectSeed`, plus `stepSeed`, `paramSeed` and
`variantSeed` for Recipes, all on core `deriveSeed`. The C# twin is
`ToyArtEngine.Server.Generation.SeedHierarchy`; both are checked against
`schemas/fixtures/seed-hierarchy.json`. `jitterScale`, `jitterYaw`, `jitterTint`, `pickVariant`,
`jitterPitch`, `jitterGain` and `instanceVariation` give seeded per-instance variation.

## Generated meshes (PROC-05)

`MeshData` is one part in one Material Family: positions, normals, uvs, a Palette Slot index per
vertex, `shade` (vertical gradient × vertex AO) and `sway` (wind weight); +Y up, meters, pivot
bottom-center, Uint32 indices. A `GeneratedMesh` has 1–4 parts with distinct families, sockets and
bounds. Colors are Palette Slots, never hex values.

- `MeshBuilder` builds one part; the primitives `roundedBox`, `bevelledCylinder`, `pill`, `blob`,
  `extrusion` and `lathe` bevel by the principles.md table.
- `transformMesh`, `mergeMeshes`, `mirrorMesh`, `unionConvex`, `setSlot`, `groupByFamily`,
  `boundsOf`, `generatedMesh`; shading with `applyVerticalGradient` and `applyToyShading` (the
  gradient only since M21); `finishMesh` groups the parts and runs `computeMeshDetail` (voxel
  ray-marched AO, curvature and edge wear in `MeshData.detail`, M21 §10) as every shipped mesh
  Generator's last step.
- `hashGeneratedMesh` (MurmurHash3 over `generatedMeshBytes`) is what hash tests and Bake Metadata
  compare. `mergeStaticItems` merges placed meshes into one part per family (Static Batches).
- `validateMeshData` and `validateGeneratedMesh` list every problem in one TAE7910.

## Shipped Generators

| Generator         | Output | What                                                                                                                     |
| ----------------- | ------ | ------------------------------------------------------------------------------------------------------------------------ |
| `cutoutOutline@1` | data   | Simple CCW polygon (hill, cloud, bush, star, rect), pivot bottom-center; Paper Cutout outlines                           |
| `scatterPoints@1` | data   | Jittered-grid points over a rectangle, at least `minDistance` apart, row-major; felt tufts in render                     |
| `toyPrimitive@2`  | mesh   | One bevelled toy shape (rounded box, cylinder, pill, blob, spinning-top lathe)                                           |
| `kitPiece@2`      | mesh   | One Kit Piece (floor, wall, corner, ramp, stair, roof, fence, path; since M21 `scallopedLedge`, `roundedStoneLedge`)     |
| `building@2`      | mesh   | A house from a shape grammar (extrude, split, repeat, attach) built from a Kit Set; ≤ 4 parts                            |
| `plant@2`         | mesh   | Trees, bushes, flowers and grass tufts with toy proportions and sway weights; since M21 `layeredTree`, `fanPalm`, `fern` |
| `rock@2`          | mesh   | Noise-displaced blobs, single or clustered                                                                               |
| `mushroom@1`      | mesh   | M21: giant and small mushrooms with scalloped, spotted vinyl caps on clay stems                                          |
| `cactus@1`        | mesh   | M21: barrel and column cacti with arms, soft spike bumps and an optional flower crown                                    |
| `rockStack@1`     | mesh   | M21: stacks of rounded blocks, cliff tiers with rolled grass lips, toy bones                                             |
| `toyFigure@1`     | figure | M21: a skinned Toy Figure on the Toy Rig from a `ToyFigureSpec` (see [Visual fidelity](#visual-fidelity-m21))            |
| `decorScatter@1`  | points | Poisson-disc points (Bridson, k = 30) with ranks, avoid shapes, density and clumping                                     |

Every mesh Generator went to version 2 in M21 because `finishMesh` now fills Mesh Detail (their
outputs changed). `plant@2` and `kitPiece@2` are supersets of version 1 (the registry holds one
version per name), and every shipped Recipe pins version 2.

Kit Pieces: `autoTile(cells, plane, tiling)` derives each cell's `sides` from its neighbours and
`tileShape` names the result; the `kitGrid` Component stores the painted cells of one Kit Set
(`sortKitCells`, `validateKitCells`, TAE7913). The building grammar's rules are data (the `rules`
param, `COTTAGE_RULES` by default); TAE7912 reports bad sizes and the depth and shape limits.

PROC-12's micro detail is GPU work: its recipes are TSL graphs in `@toyart/render` with their own
versions (`DETAIL_RECIPE_VERSIONS`).

## Recipes and Generator Presets (PROC-02, PROC-16)

A Recipe is a Data Document (`*.recipe.json`, format `recipe`, asset type `recipe`) referenced by
name (`tree.round-oak`). A single-Generator Recipe names one Generator and partial params, may
`extends` another Recipe of the same Generator, and may give `[min, max]` ranges that are sampled
per seed. A step Recipe runs steps in order: a `decorScatter` step `place`s weighted Recipes on its
points with per-instance variation, and later steps can `avoid` earlier steps' instances.

```json
{
  "type": "recipe",
  "formatVersion": 1,
  "id": "recipe.tree-tall-pine",
  "doc": "A taller cone fir.",
  "extends": "tree.cone-fir",
  "generator": "plant",
  "generatorVersion": 1,
  "name": "tree.tall-pine",
  "params": { "height": [5, 7] },
  "seed": null,
  "steps": [],
  "tags": ["tree"]
}
```

- A **Generator Preset** is a named, seed-less single-Generator Recipe. The 40 shipped ones live in
  `presets/` (`SHIPPED_RECIPES`): trees, bushes, flowers, a grass tuft, rocks, Kit Sets (`kit.*`),
  houses, a plank bridge and `scatter.meadow`, plus the 18 M21 nature Recipes (`tree.layered-oak`,
  `tree.layered-birch`, `tree.fan-palm`, `bush.clump`, `fern.clump`, `flower.cluster`,
  `mushroom.giant`, `mushroom.small-cluster`, `cactus.column`, `cactus.barrel`, `gourd.lobed`,
  `rock.stack`, `cliff.tier`, `rock.stepping-stone`, `kit.scalloped-ledge`,
  `kit.rounded-stone-ledge`, `bones.toy`, `post.round-fence`). Decor presets never use the
  reserved gameplay slots.
- Since M21 a Recipe may set `"impostor": true` at its top level (optional; the format stays 1):
  its output is an Impostor species that render draws as atlas cards far away. The shipped trees,
  `bush.clump`, `fern.clump`, `mushroom.giant`, `cactus.column`, `rock.stack`, `cliff.tier` and
  `rock.stepping-stone` set it. Since M23 such a Recipe may also set `"impostorVariants": n` (an
  integer 1–16, default 6): Critical placements of it draw with one of n Impostor Variant seeds
  (`impostorVariantSeed` in `@toyart/render`), so they share a few species. Outside that range or
  without `"impostor": true` it is TAE7966 (listed in TAE7904 next to other problems).
- Since M23 a recipe job's `RecipeInput.decor` (default true) set to false skips the steps whose
  placed Recipes are all tagged `decor` and places nothing on a point that picks a `decor` Recipe;
  render sets it for Open World ring Chunks beyond the decor cull distance. `isDecorRecipe(library,
  name)` (`@toyart/procgen/generators`) is the shared rule.
- The Resource `recipes` (`recipesOf(world)`, a `RecipeLibrary`) gets the shipped presets from
  `loadGenerators`; the engine adds the Project's after them. `resolveRecipe` gives complete params (defaults ← `extends` chain ←
  params ← overrides, ranges sampled with `paramSeed`); `runRecipe` gives distinct meshes and one
  `InstanceBatch` per mesh (transforms, tints, ranks).
- The `recipe` Component (`recipe`, `seed`, `overrides`, `size`, `avoid`) puts a Recipe on an
  Entity; `overridesOf(component)` turns its overrides into plain values. The Level stores the
  Component, never the output.
- Errors TAE7904–TAE7909: invalid, unknown or duplicate Recipe, Generator Version mismatch, cycle,
  critical step on the client.

## Visual fidelity (M21)

- **Mesh Detail (PROC-34).** `MeshData.detail` holds 4 floats per vertex (`MESH_DETAIL_STRIDE`):
  hemisphere AO (1 = open), curvature (−1..1, convex > 0), edge wear (0..1) and a spare.
  `computeMeshDetail(mesh, options?)` (pure; voxel distance field ray march with a ground plane,
  curvature over welded neighbours, wear = convexity × seeded noise) fills every part at once, so
  parts occlude each other; `finishMesh(parts, sockets?, { seed })` in
  `@toyart/procgen/generators` is the shared last step of every mesh Generator. `neutralMeshDetail`
  is `(1, 0, 0, 0)`. `shade` holds the vertical gradient only; `applyVertexAo` is gone.
  `terrainDressing@1` keeps neutral detail. Transferables, `validateMeshData` and
  `hashGeneratedMesh` include `detail` and `bake`. Since M23 (PERF-22) the AO tracer
  (`mesh_ao.ts`) casts 12 rays of a two-dimensional Sobol set (mean AO error 0.0197 against a
  256-ray reference, held at ≤ 0.023), and 6,000 vertices take about 3.4 ms; `bench:check` holds
  `mesh_detail_bench.ts` to 4 ms as a reference-calibrated absolute limit. `MESH_DETAIL_VERSION`
  (2) is part of every Generation Cache key (`meshDetail@2`), so older detail misses.
- **Texture Bake specs (PROC-33).** `MeshData.bake` (`TextureBakeSpec | null`; `MeshBuilder.bake`)
  names a part's own bake: `recipe` (`BakeRecipeId`, one of `BAKE_RECIPES`), `seed`, `params`,
  `tileM`; null uses the family's bake from style. `BAKE_RECIPE_INFO` lists each recipe's params,
  ranges, defaults and default `tileM`; `validateBakeSpec` (TAE7963); `bakeCacheKey(spec, sizePx,
  backend)` fills every default, so specs that bake the same pixels share one key;
  `BAKE_RECIPE_VERSIONS` are part of every key. The GPU graphs live in `@toyart/render`.
- **Generation Cache.** `openGenerationCache(options?)` opens the IndexedDB database
  `toyart-generation` (version 3: stores `bake`, `impostor`, `figure`, `job`, `thumbnail` plus an `entries`
  metadata store for the LRU), capped at `GENERATION_CACHE_MAX_BYTES` (96 MiB); any failure turns it into a no-op for the
  session (`stats.failures`). `createNoopGenerationCache()` and `createMemoryGenerationCache()`
  for tests. `sessionGenerationCacheOf(world)` is the one cache a Game session shares (bakes,
  figures, Impostors) with `enabled` (`game.generation.cache`, `?nocache=1`) and `engineVersion`.
  Loaded lazily with the first lookup; never used by a Generator (Generators stay DOM-free).
- **Toy Figures (PROC-35).** Types `ToyFigureSpec`, `ToyFigureArchetype` (`TOY_FIGURE_ARCHETYPES`),
  `GeneratedFigure`, `FigureBone`, `FigurePartSlot`; `TOY_RIG_BONES` (14 bones, parent first),
  `FIGURE_PARTS` (four per slot), `FACE_EXPRESSIONS` and the face atlas layout
  (`FACE_ATLAS_COLUMNS` × `FACE_ATLAS_ROWS`, `faceAtlasCell`), `faceQuadOf` and
  `faceSurfacePoint` (a face quad point wrapped onto the head ellipsoid) are eager. The Generator
  `toyFigure@1` (output kind `figure`), `buildToyFigure`, `FIGURE_TRIANGLE_BUDGETS` (TAE7965),
  `validateToyFigureSpec` (TAE7964), `randomToyFigureSpec(seed, archetype)`,
  `toyFigureParams`/`toyFigureSpecOfParams`, the CPU face atlas painter `paintFaceAtlas` and the
  cache codec `encodeGeneratedFigure`/`decodeGeneratedFigure` are in `@toyart/procgen/generators`.
- **Nature (PROC-36).** `mushroom`, `cactus` and `rockStack` (and the M21 forms of `plant` and the
  ledge kinds of `kitPiece`) are exported from `@toyart/procgen/generators`; each part names its
  Material Family and bake.
- **Grass Field density.** `decodeGrassDensity`, `encodeGrassDensity`, `paintDensity`,
  `densityCoverage` and `grassGridSize` (eager, pure) read and paint a `grassField`'s base64
  density grid; the grass renderer and the editor's grass brush share them.

## Generation Pool (PROC-04)

`createGenerationPool({ size, generators, createWorker?, workerGenerators? })` runs `recipe`,
`generator` and `merge` jobs in module workers (`size: 0` runs inline; any size but an integer in
0..4 is TAE7916, and `createProcgenPlugin({ generationWorkers })` checks it at startup). Since M23
(PERF-22) a Game without `generationWorkers` gets `generationPoolSize(capabilities)`: `cores − 1`
up to 5 cores, `cores − 2` from 6, clamped to 1..`MAX_GENERATION_WORKERS` (4), then at most 2 with
`deviceMemoryGb ≤ 4` and 1 with `≤ 2` (`GenerationPoolCapabilities`; a missing core count counts
as 2). `defaultGenerationPoolSize()` stays for headless use. Jobs queue by priority, then FIFO; they cancel by `AbortSignal` or
`cancelGroup(group)`, and results transfer their typed-array buffers. `whenIdle()` resolves when
nothing is pending; `dispose()` terminates the workers. A failed job rejects with TAE7911, as does a
job that is not structured-cloneable; a worker that crashes is terminated and replaced.

- A recipe job's `recipes` is `library.closure(recipe, { generators, overrides })`: with the
  Generators and the run's overrides the closure also holds the Recipes that a `recipeParams` param
  names through its default or an override (a building without `kit`, `kit=kit.hedge`,
  `house.cottage.kit=...`), so the worker's library and a bake's Bake Metadata are complete.

- The Plugin `procgen` provides the lazy Resource `generationPool` (`generationPoolOf(world).get()`
  creates the pool on first use, once `loadGenerators` installed the generation code; it is
  disposed with the World). A Level without `recipe` and
  `kitGrid` Components never starts a worker.
- Since M21 (PERF-14) the pool keeps results in the session Generation Cache: a run with
  `cache: true` whose Generators all ship with the engine (merges included) is looked up under
  `job` (key: sha-256 of the job's bytes and its Generator ids) and answered without a worker on a
  hit; a computed result is stored. Render passes it for Recipe jobs without Critical Data, Kit
  Pieces and Static Batch merges, so a warm load of a Level starts no worker. Game Generators'
  jobs always run (their code is in no key). A cached answer is not timed (`onTimed`, `jobMs`).
- The default worker (`createDefaultGenerationWorker()`) serves the shipped Generators. A Game with
  its own Generators writes a module worker on the public entry `@toyart/procgen/worker`:

  ```ts
  // generation_worker.ts
  import { serveGenerationWorker } from "@toyart/procgen/worker";
  import { pebbleRing } from "./pebble_ring.ts";
  serveGenerationWorker({ generators: [pebbleRing] });
  ```

  and passes `createGame({ generators: [pebbleRing], generationWorker })` with `generationWorker =
  () => new Worker(new URL("./generation_worker.ts", import.meta.url), { type: "module" })`.
  Without it, jobs that need a Game Generator run inline with a one-time TAE7911 warning.

## GLB bakes (PROC-17)

`writeBakedGlb(mesh, metadata)` writes a deterministic GLB (one primitive per family and Palette
Slot, `extras.toyart` materials) carrying Bake Metadata: the Recipe, Generator Version, seed,
resolved params, the Recipe closure and the mesh hash. `readBakeMetadata` reads it (TAE7914 when
missing or malformed) and `verifyBake(glb, generators)` regenerates the mesh and compares hashes.

## Critical input (M12)

Clients never run a critical step (ADR 0017). A Level Recipe's critical outputs arrive from the
Game server as Critical Data and reach `runRecipe` as `input.critical` (by step id): a critical step
with an input is skipped, scatter points get their `y` from the terrain and keep clear of Proxies
and layout walls, and `decorScatter`'s `onLayout` (`any`, `avoid`, `only`) places points by the
layout's walkable cells. The cosmetic Generator `terrainDressing@1` builds the felt terrain mesh,
edge skirts and per-vertex material splat from a terrain output (TAE7917 without one). The
runtime Component `criticalInput` (`chunkX`, `chunkZ`, `revision`) marks a `recipe` or `kitGrid`
Entity built from Critical Data. Guide: [docs/critical-generators.md](../../docs/critical-generators.md).

## Open Worlds (M13)

- **`criticalInput` v2** adds `detail: "full" | "low"` (default `"full"`, with a migration). A
  `low` Recipe Entity of a low-detail Chunk runs only its `terrainDressing` steps, from the 17 × 17
  Chunk Summary, and skips every scatter, plant, rock and Kit step.
- **`context.lod`** (`0 | 1 | 2`, default 0, REN-19): `plant`, `rock` and `terrainDressing` make
  simpler meshes at higher levels (fewer segments, lower subdivision, every 4th terrain sample at
  2); other Generators ignore it. The mesh cache key includes it. Render Chunks two or more from the
  ring centre run with `lod = 1`, low-detail Chunks with `lod = 2`.
- **Job timing.** The Generation Pool reports per-job worker time (`game.generation.stats().jobMs`);
  `game.openWorld.stats().generation` reads it (the M13 budget is 8 ms per Chunk).
- **Large coordinates** (PROC-18). Seed from Chunk Keys and Chunk-local positions, never from
  absolute float positions; shader-side patterns use render's periodic helpers.

## SFX synth (PROC-13, M14)

`@toyart/procgen/sfx` renders SFX Presets, sfxr-style parameter sets with toy voices, into mono
samples (M14 contract §9.1–§9.3, ADR 0093). The preset types (`SfxPreset`, `SfxLayer`, ...) are
exported as types from `@toyart/procgen`; the code loads on demand (`@toyart/audio/runtime`
imports it with `import()`) and also runs inside the `toy-synth` AudioWorklet, so it is DOM-free
and imports only core's pure seed, PRNG and error helpers. Playing presets, defining a Game's own
and the console tweak are in the guide [docs/audio.md](../../docs/audio.md#sfx-presets); the
sandbox's `deno task assets:generate` renders its music box tune with `renderSfx`.

```ts
import { hashSamples, renderSfx, sfxVariantSeed, SHIPPED_SFX_PRESETS } from "@toyart/procgen/sfx";

const samples = renderSfx(SHIPPED_SFX_PRESETS.boing, {
  seed: sfxVariantSeed("boing", 0),
  sampleRate: 48000,
  variation: { pitchScale: 1.2 }, // optional: pitchScale, decayScale, gainDb
});
hashSamples(samples); // 8 hex digits: FNV-1a over the Float32 bits, for tests
```

- **Pure.** The same `(preset, seed, sampleRate, variation)` gives byte-identical samples in one
  build, on the main thread and in the worklet. Float64 math, Float32 output, no `Math.random`.
  Layer `i` draws its ranges, arpeggio order and grains from `deriveSeed(seed, "layer", i)` and its
  noise from `deriveSeed(seed, "noise", i)`.
- **Output.** `sfxLength(preset, sampleRate, variation)` samples: the longest layer (delay,
  envelope with decay × `decayScale`, arpeggio steps or grain span, click) plus a 10 ms silent
  tail. Peak-normalized to `SFX_PEAK` (0.5, −6 dBFS), then scaled by `variation.gainDb`.
  `pitchScale` multiplies audible frequencies (pitches, filter cutoffs and sweeps, formants), not
  vibrato or wobble rates. The per-play `jitter` of a preset is applied by the audio runtime at
  playback (`playbackRate` and gain), never in the render.
- **Voices.** `sine`, `triangle`, PolyBLEP `square` (with `duty`) and `saw`; `noise` (core's PRNG)
  and `pinkNoise` (Paul Kellet's filter); `modal` (decaying sines at `modes × f`, mode `k` with
  weight `1/(k+1)` decaying over `decayMs / ratio`); `fm` (sine carrier, sine modulator at
  `ratio × f`, index × envelope); `kazoo` (saw through band-passes at `formantHz` and 2.4 × it);
  `pluck` (a Karplus-Strong string excited by a seeded white-noise burst from the layer's noise
  seed, with a two-point averaging loop filter and an all-pass that adds the fractional delay, so
  strings stay within 5 cents from 55 Hz to 2 kHz at 48 kHz; `pluck` layers reject slides and
  vibrato).
- **Shaping.** Envelope: linear attack, sustain at `sustainLevel` (settling from the peak within
  5 ms), exponential decay to −60 dB that ends at exactly 0. Slides over the whole note
  (exponential by default; `slideVia` makes a three-point slide through the middle). Vibrato rate
  moves linearly to `vibratoEndRatio` × its start. Arpeggio notes each get the full envelope;
  `shuffle` permutes them per variant. Grains (one layer has either an arpeggio or grains) start
  in `[0, spanMs − lengthMs.max]`, fit the envelope's shape to their length and move ±3 semitones.
  Filters are TPT state-variable filters over the layer's sum, sweeping exponentially to `toHz`
  across the layer; `wobble` dips the amplitude to `1 − depth`; `clickMs` adds a fading white-noise
  click at the layer's start.
- **Validation.** `validateSfxPreset(value)` throws one TAE7950 naming the first bad path
  (`layers[0].pitch.startHz`) with every problem attached: 1–4 layers, at most 2000 ms, frequencies
  20–20000 Hz (slides, arpeggio steps and grain pitch included), Q 0.1–30, at most 8 arpeggio notes,
  8 grains, 2 filters and 6 modes; unknown fields are rejected. `renderSfx` validates its preset and
  options too.
- **Shipped presets.** `SHIPPED_SFX_PRESETS` holds the 15 families of
  [audio-style.md](../../docs/art-style/audio-style.md#procedural-sfx-families) (`plink`, `pop`,
  `boing`, `feltThump`, `woodClack`, `paperRustle`, `whoosh`, `sparkle`, `bonk`, `squeak`,
  `uiClick`, `uiTick`, `splash`, `powerUp`, `hurt`) plus `plasticClick`. `shipped_sfx_presets_test.ts`
  pins the hash of seed 1 at 48 kHz for each; a deliberate DSP change updates those hashes and the
  generated worklet bundle together.

## Procedural music (PROC-14, M15)

`@toyart/procgen/music` is the music sequencer and the Toy Instrument bank (M15 contract §6.1, §7,
§8.4). The types (`MusicScore`, `MusicStyle`, `MusicSong`, `ToyInstrument`, ...) are exported as
types from `@toyart/procgen`; the code loads on demand and is pure, DOM-free and worker-safe (it
imports core's seed, PRNG and error helpers by file). `@toyart/audio` plays the songs; playing,
intensity and Music Zones are in the guide [docs/music.md](../../docs/music.md).

```ts
import {
  generateSong,
  hashSongNotes,
  musicAreaSeed,
  SHIPPED_MUSIC_STYLES,
} from "@toyart/procgen/music";

const village = generateSong(SHIPPED_MUSIC_STYLES["cozy-village"], 1);
village.layers; // base, rhythm, melody, sparkle, tension, world
hashSongNotes(village); // 8 hex digits over the note list, for tests
// A new area of the Game World: same tempo and key, a new Motif.
const meadow = generateSong(
  SHIPPED_MUSIC_STYLES["cozy-village"],
  musicAreaSeed(worldSeed, "meadow"),
  {
    bpm: village.bpm,
    key: village.key,
  },
);
```

- **Deterministic.** The same `(style, seed, overrides)` gives a deep-equal `MusicSong`. The song
  seed draws, in order, the tempo, key, scale, one progression per section name and the Motif;
  every other part (lead, base, rhythm, sparkle, tension, world, humanizing, variations) draws
  from `songPartSeed(seed, part, section, ...)`. Overrides replace a draw and keep the order, so
  the progressions and the Motif's degrees stay. `generate_song_test.ts` pins seed 1's hash per
  shipped style.
- **Rules** (§7.3, each tested over 200 seeds per shipped style, and 50 seeds of a 3/4 waltz and of
  a 16-bar test style, in `music_rules_test.ts` and `music_rules_parts_test.ts`; the interval
  shares are checked on 4/4 styles only, where the waltz's repeated Motif can push one seed past
  ±0.1): one section per form name, 8 or 16 bars of 4-bar patterns, `next`
  following the form; one chord per bar repeated every 4 bars (a varied section such as `A2` plays
  its original's progression); a Motif of 4–8 notes over 1–2 bars, stated in bar 1 of the first
  section and varied (transposed, displaced half a bar, or inverted on 7-note scales) at the start
  of every later phrase; lead interval shares within ±0.1 of the style's, at most 5 % leaps beyond
  a fifth, chord tones on beats 1 and 3, inside a window of `rangeSemitones`; lead on 8ths and
  quarters with syncopations on the "and" of 2 or 4, at most one rest bar per 4; bass in C2–C3,
  sparkle above the lead; every 8 bars one of lead rhythm, sparkle pattern, chord voicing or
  percussion fill mutates; swing, ±`timingMs` nudges and ±`velocity` velocities; `world` repeats
  the melody on the world instrument.
- **Styles.** `SHIPPED_MUSIC_STYLES`: `cozy-village` (Diorama: 84–100 BPM, major and major
  pentatonic, swing 0.55, marimba lead) and `bouncy-meadow` (Storybook: 112–132 BPM, major and
  Mixolydian, swing 0.58, xylophone lead). `validateMusicStyle` (TAE7960) lists every problem.
- **Toy Instruments.** `TOY_INSTRUMENTS` holds `musicBox`, `xylophone`, `marimba`,
  `glockenspiel`, `toyPiano`, `kazoo`, `flute`, `pluck`, `bass`, `pad` (pitched SFX Presets that
  sound at their base note, rendered at Pitch Zones by the audio runtime) and the `feltDrums` kit
  (`DRUM_PIECES`). `validateToyInstrument` (TAE7961) checks a Game's own.
- **General MIDI.** `gmProgramInstrument(program)` maps all 128 programs to the nearest Toy
  Instrument; `gmDrumPiece(key)` maps percussion keys to drum pieces; `GM_DRUM_KEYS` are the keys
  the sequencer writes.
- **Scores and theory.** `validateMusicScore` (TAE7962) checks any Music Score; `NOTE_NAMES`,
  `SCALES`, `noteNumber`, `scaleNotes`, `chordOf` (roman numerals with `b`/`#`, `°`, `+`, `7`,
  `maj7`, `6`, `sus2`, `sus4`, `add9`) and `chordNotes` are the theory the sequencer uses.

## Responsibilities

- Building blocks and meshes: kit pieces, rocks, plants and houses via simple grammars.
- Texture Bake specs (the GPU bake graphs are in render), Mesh Detail, Toy Figures and the
  nature Generators (M21).
- sfxr-style SFX synth with toy presets (`@toyart/procgen/sfx`).
- Pattern-based generative music sequencer with style rules and adaptive layers, and the Toy
  Instruments (`@toyart/procgen/music`).
- Seeded RNG helpers; output does not need to be bit-identical across clients.

## Must NOT

- Implement CRITICAL generators (terrain collision, layouts, nav data, spawns, loot). Those are C# on the server; clients never regenerate critical data.
- Touch the DOM or three.js scene graph directly from generation code, so Generators can run in
  Web Workers (the Generation Cache is the one DOM module: IndexedDB, loaded lazily on the main
  thread).

## Dependencies

- `@toyart/core`
- `@toyart/assets` (the `recipe` document format)
