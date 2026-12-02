# M11 runtime API contract

- Status: accepted for implementation; **binding for M11** (milestone [M11 Procedural Building Blocks](../roadmap/m11-procedural-building-blocks.md)). Where it disagrees with the M01–M10 contracts, this document wins.
- Date: 2026-12-02
- Toolchain: unchanged from M10 (Deno 2.9.5, .NET SDK 11.0.100). No new npm or NuGet package.

Several engineers implement M11 against this document **in parallel**. It fixes the generated mesh
format, the seed hierarchy, Recipes and Generator Presets, the shipped Cosmetic Generators, the
generation worker pool, Kit Pieces and auto-tiling, the building grammar, scatter, the render path
for generated content, the editor Kit brush, baking, previews, error codes and test locations. The
M01–M10 contracts stay binding for everything this document does not change. Terms follow
[CONTEXT.md](../../CONTEXT.md); the terms M11 adds are listed in §17.4.

Approach in one paragraph: **generation is data in, typed arrays out.** A Recipe (a `recipe` Data
Document) names a Generator, its Generator Version and its params, or a list of steps; a Generator
Preset is a seed-less Recipe such as `tree.round-oak`. Generators are pure functions in
`@toyart/procgen` that return `MeshData` (typed arrays carrying Palette Slots, not colors) and run in
a pool of module Web Workers. Render turns the output into instanced batches (two or more instances
of a mesh) or per-Chunk static batches (single meshes), resolves Palette Slots against the active
Style Preset, sways foliage in the vertex stage and thins decor by a per-instance rank when the
Quality Preset changes. Kit Pieces are painted into one `kitGrid` Component per Kit Set; auto-tiling
is derived, never stored. Previews are drawn by a CPU rasterizer; bakes are GLBs with Bake Metadata.

How to read the signatures: same rules as M01–M10 (code blocks are the public contract; MUST and
"fails with TAEnnnn" are binding and tested; **TUNED** numbers live in one named constant).

## Contents

0. Decisions at a glance
1. Invariants
2. Packages and file layout
3. Generated meshes: `MeshData`, builder, primitives, utilities (PROC-05)
4. Seed hierarchy (PROC-03)
5. Variation helpers (PROC-15)
6. Recipes and Generator Presets (PROC-02, PROC-16)
7. Generation pool (PROC-04, PERF-07)
8. Shipped Generators and Generator Presets (PROC-06–PROC-09, PROC-11)
9. Kit Pieces, Kit Sets, auto-tiling and Kit Grids (PROC-06)
10. Building grammar (PROC-07)
11. Render: generated content, instancing, static batches, density (REN-18, PERF-06, PROC-11)
12. Engine wiring, `game.generation`, Kit Grid colliders
13. Editor: Kit brush, Recipe drop, overrides, bake (EDT-09)
14. Tools: preview, bake, catalog, schemas (DEV-24, PROC-17, PROC-16)
15. Errors
16. Tests, exit criteria and CI
17. Streams, ADRs, doc updates, terms
18. Deferred

---

## 0. Decisions at a glance

| Question              | Decision                                                                                                                                                                                        |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Generated mesh format | `MeshData`: positions, normals, uvs, indices, a Palette Slot index and a shade per vertex, a sway weight per vertex, one Material Family; a `GeneratedMesh` is 1–4 parts (ADR 0078)             |
| Colors                | Palette Slots in the data, resolved by render against the active Style Preset; a palette change recolors, never regenerates                                                                     |
| Seeds (PROC-03)       | `chunkSeed(world, chunk)`, `generatorSeed(parent, name)`, `objectSeed(parent, index)` over core `deriveSeed`; C# `SeedHierarchy`; shared vectors `schemas/fixtures/seed-hierarchy.json`         |
| Recipes               | Data Document `recipe` (`*.recipe.json`, format version 1); one Generator or a list of steps; number params may be `[min, max]` ranges sampled by the seed; steps are `cosmetic` or `critical`  |
| Generator Presets     | Seed-less single-Generator Recipes named `<kind>.<name>` (`tree.round-oak`); shipped in `packages/procgen/presets/`, Projects add their own; referenced by name like Style Presets (ADR 0077)   |
| Worker pool           | Module Web Workers, `min(4, hardwareConcurrency − 1)`, at least 1; inline when size is 0 or a job needs a Generator the worker lacks; transferable buffers; `AbortSignal` and groups (ADR 0079) |
| Kit Pieces            | One Generator `kitPiece@1` (8 piece kinds, a sides mask, sockets); Kit Sets are its Generator Presets; auto-tiling by a 4-neighbour mask (`area`, `line`, `none`)                               |
| Painted Kit Pieces    | Component `kitGrid` (one Entity per Kit Set and plane) holding integer cells; auto-tiling derived at render time; one undo step per stroke (ADR 0080)                                           |
| Building grammar      | Four operators: `extrude`, `split`, `repeat`, `attach`; rules are data in the Generator Preset; depth ≤ 16, shapes ≤ 4096                                                                       |
| Render                | Mesh with ≥ 2 instances → `InstancedMesh`; single meshes → static batch per Chunk and Material Family merged in a worker; vertex colors; sway and distance fade in TSL                          |
| Density by Quality    | New Quality field `decorDensity` (low 0.25, medium 0.6, high 1); instances carry a rank and are sorted by it, so a Quality change sets `count` only; felt tufts keep `scatterDensity`           |
| Main-thread budget    | Applying results is sliced: at most `GENERATION_APPLY_BUDGET_MS` (4 ms, TUNED) per Frame                                                                                                        |
| Editor                | Kit brush tool and panel; Recipe Assets drop into the viewport; `recipe.overrides` inspector; "Bake Recipe to GLB" uploads through the M08 asset upload                                         |
| Bake (PROC-17)        | Dependency-free GLB writer in procgen; `asset.extras.toyart.bake` holds the resolved Recipe, Generator Version, seed and mesh hash; `procgen:bake --verify` regenerates and compares            |
| Preview (DEV-24)      | `deno task procgen:preview`: CPU rasterizer (toon ramp, vertex colors, z-buffer) to a contact sheet PNG; `--all` in CI (ADR 0081)                                                               |
| Catalog               | `recipes` section in the engine catalog (shipped presets) and the project catalog (shipped plus the Project's `*.recipe.json`)                                                                  |

### 0.1 Checks the design rests on

- `new Worker(new URL("./x.ts", import.meta.url), { type: "module" })` is the pattern Vite bundles
  into a worker chunk, and Deno runs module workers with the parent's permissions; so one worker
  entry serves the sandbox, the demo, generated Games and `deno test`.
- Typed arrays whose buffers are listed as transferables move between threads without a copy; a
  buffer used by several views is transferred once.
- three.js `InstancedMesh.count` may be lowered at any time without reallocating, so density can
  change with no new buffers (the felt tufts already rely on it, M03 §9.4).
- `@toyart/assets` imports only `@toyart/core` and no DOM or three.js, so procgen stays worker-safe
  after gaining the `procgen → assets` edge that `overview.md` planned for M11.
- GLB is a 12-byte header plus a JSON and a BIN chunk; a writer for positions, normals, uvs,
  COLOR_0 and indices fits in one small file and writes the same bytes for the same input.

### 0.2 Considered and not adopted

Colors baked into generated vertices (a palette change would regenerate everything); one Entity per
painted Kit Piece (hundreds of Entities per wall, one save entry each); storing auto-tiled pieces
(a stale neighbour after every erase); true mesh booleans (costly, fragile; `unionConvex` removes
hidden faces of convex parts instead); rendering previews through Playwright (slow, GPU-dependent,
needs a browser in CI for a CLI); `gltf-transform` in procgen (an npm dependency in worker code);
Level-wide `settings.recipe` (stays reserved for M12, which runs Critical steps per Chunk).

---

## 1. Invariants

1. M01–M10 invariants hold. Every M01–M10 test, Input Recording, Visual Baseline and allocation
   gate passes unchanged; no Reference Level gains generated content.
2. `@toyart/procgen` imports only `@toyart/core` and `@toyart/assets`; no DOM, no three.js, no npm
   module. Everything it exports runs in a Worker.
3. A Generator is pure: the same `(seed, params, input)` gives byte-identical output within one
   build, inline or in a worker (hash test, §16).
4. Clients never run a `critical` Recipe step (ADR 0017); the client runtime fails with TAE7909.
5. Generated content is derived render state. The Level stores `recipe` and `kitGrid` Components,
   never their output. Saves, the editor and networking read the same Component data.
6. No main-thread task caused by generation exceeds 50 ms: worker work is unbounded, main-thread
   apply work is sliced by `GENERATION_APPLY_BUDGET_MS`.
7. A Level without `recipe` and `kitGrid` Components creates no worker, no pool and no batches.
8. Palette Slots, never hex values, appear in Recipes, Generator Presets and `MeshData`. Decor
   Generator Presets never use the reserved gameplay slots (`hero-primary`, `collectible`, `hazard`,
   `hazard-stripe`); the preset test enforces it.

---

## 2. Packages and file layout

Layering change: **procgen imports core and assets** (`ALLOWED_PACKAGE_IMPORTS.procgen = ["core",
"assets"]` in `packages/engine/src/layering_test.ts`; `overview.md` turns the dashed M11 edge solid).
No other edge changes. Render already imports procgen.

```text
packages/procgen/
  mod.ts                         public API (everything below that is not internal)
  worker.ts                      public worker entry API: serveGenerationWorker
  presets/*.recipe.json          shipped Generator Presets (§8)
  src/
    mesh/      mesh_data.ts, mesh_builder.ts, mesh_ops.ts, mesh_hash.ts, shading.ts,
               primitives/{rounded_box,bevelled_cylinder,pill,blob,extrusion,lathe}.ts
    seeds/     seed_hierarchy.ts
    variation/ variation.ts
    recipes/   recipe_format.ts, recipe_document.ts, resolve_params.ts, recipe_library.ts,
               run_recipe.ts, recipe_output.ts, shipped_presets.ts
    worker/    generation_pool.ts, generation_job.ts, generation_worker.ts (serve), default_worker.ts,
               transferables.ts, inline_runner.ts
    kit/       kit_piece_kinds.ts, kit_piece_generator.ts, kit_piece_meshes.ts, auto_tile.ts,
               kit_grid_component.ts, kit_sockets.ts
    grammar/   grammar_rules.ts, evaluate_grammar.ts, building_generator.ts
    plants/    plant_generator.ts
    rocks/     rock_generator.ts
    scatter/   poisson_disc.ts, decor_scatter_generator.ts, avoid_shapes.ts
    primitives/toy_primitive_generator.ts
    recipe_component.ts
    bake/      write_glb.ts, bake_metadata.ts, bake_mesh.ts
packages/render/src/backend/generated/
    generated_geometry.ts, palette_colors.ts, instanced_batches.ts, static_batches.ts,
    generated_vertex.ts (TSL sway + fade), generated_content.ts (systems), apply_queue.ts
packages/engine/src/generation/
    generation_wiring.ts, generation_facade.ts, kit_grid_colliders.ts, project_recipes.ts
packages/editor/src/kit_brush/     kit_brush_tool.ts, kit_brush_panel.tsx, kit_cells.ts,
                                   kit_commands.ts, brush_plane.ts
packages/editor/src/recipes/       recipe_drop.ts, overrides_editor.tsx, bake_command.ts
tools/procgen/                     preview.ts, rasterize.ts, contact_sheet.ts, bake.ts (+ tests)
server/src/ToyArtEngine.Server/Generation/SeedHierarchy.cs
server/tests/ToyArtEngine.Server.Tests/Generation/SeedHierarchyTests.cs
schemas/fixtures/seed-hierarchy.json
schemas/recipe.schema.json         generated
apps/sandbox/content/recipes/      village.sample.recipe.json, tree.tall-pine.recipe.json
apps/sandbox/content/levels/       level.procgen-village.level.json, level.procgen-grass.level.json
apps/sandbox/e2e/procgen.e2e.ts    long-task, draw-call and painting checks
```

Files over ~300 lines are split (DEV-06). Every public symbol has a doc comment.

### 2.1 Implementation notes

- Implementation note (A, B): both stream branches started from `main`; stream A reset its branch to
  this branch's tip, stream B copied the contract, ADRs and shared procgen files unchanged. Stream
  A's stubs (`mesh_generators.ts`, `shipped_presets.ts`, `static_merge.ts`) were replaced by
  stream B's files at integration.
- Implementation note (A): minimal edits outside the stream's file list: the editor's
  `assets_panel/asset_list.ts` and `asset_row.tsx` (`recipe` in the group order and the glyph
  `RC`, because both are typed over every `AssetType`); the `@toyart/procgen/worker` Managed Import
  in `templates/content/toyart-game/client/deno.json`; the fixture link in the C# test `.csproj`;
  `recipe` and `kitGrid` rows in the tests that list every Component, asset type and loader. C#
  `DocumentIds` is unchanged: Recipes are not Project Documents of the M06 document routes.
- Implementation note (B): helper files beyond the layout above: `mesh/affine.ts`, `mesh/noise.ts`,
  `mesh/mesh_test_helpers.ts`, `kit/kit_slab.ts`, `kit/kit_wall_meshes.ts`,
  `kit/kit_piece_params.ts`, `kit/kit_cells.ts`, `grammar/building_context.ts`,
  `grammar/building_pieces.ts`, `grammar/building_roofs.ts`, `plants/plant_parts.ts`,
  `plants/small_plants.ts`, `recipes/preset_test_helpers.ts`, `generators/mesh_generators.ts`
  (`MESH_GENERATORS`) and `src/shipped_generators.ts` (`SHIPPED_GENERATORS`, so worker entries
  import it without the Plugin).
- Implementation note (integration): the Recipe test support has two Generator lists:
  `TEST_GENERATORS` (fakes whose names do not clash with shipped Generators, used next to
  `SHIPPED_GENERATORS` in the pool and Plugin tests) and `RECIPE_TEST_GENERATORS` (adds a fake
  `decorScatter` with exact grid points, for registries without the shipped Generators).
  `worker/generation_pool.ts` is about 307 lines, slightly over the guideline.

---

## 3. Generated meshes: `MeshData`, builder, primitives, utilities (PROC-05)

### 3.1 Types (`src/mesh/mesh_data.ts`)

```ts
/** One part of a generated mesh: one Material Family, indexed triangles, +Y up, meters,
 *  pivot bottom-center (asset-authoring.md). Every array is tightly packed and owned. */
export interface MeshData {
  /** xyz per vertex. */
  readonly positions: Float32Array;
  /** Unit xyz per vertex. */
  readonly normals: Float32Array;
  /** uv per vertex. */
  readonly uvs: Float32Array;
  /** Index into `slots` per vertex. */
  readonly slotIndices: Uint8Array;
  /** Lightness factor per vertex (vertical gradient × vertex AO); 1 = unchanged; 0.5..1.5. */
  readonly shade: Float32Array;
  /** Wind sway weight per vertex: 0 rigid (trunks, rocks, Kit Pieces) … 1 free tip. */
  readonly sway: Float32Array;
  /** Counter-clockwise triangles. Uint32 always (simplicity over 2 bytes per index). */
  readonly indices: Uint32Array;
  /** Palette Slot names (kebab-case), 1..255 entries. */
  readonly slots: readonly string[];
  /** Material Family name (`felt`, `wood`, `clay`, ...); checked by render, not procgen. */
  readonly family: string;
}

/** A Generator's mesh output: 1..4 parts with distinct families, plus optional sockets. */
export interface GeneratedMesh {
  readonly parts: readonly MeshData[];
  /** Named attachment points in mesh space (Kit Pieces, §9.3). */
  readonly sockets: readonly MeshSocket[];
  /** Axis-aligned bounds over every part. */
  readonly bounds: { readonly min: Vec3; readonly max: Vec3 };
}

export interface MeshSocket {
  readonly name: string; // "north", "east", "south", "west", "top", "bottom", or Generator-specific
  readonly position: Vec3;
  readonly normal: Vec3; // unit, pointing out of the piece
}

/** Throws TAE7910 listing every problem: array lengths, NaN/Infinity, index out of range,
 *  slot index out of range, non-unit normal (|len − 1| > 1e-3), more than 255 slots. */
export function validateMeshData(mesh: MeshData): void;
export function validateGeneratedMesh(mesh: GeneratedMesh): void;
export function meshVertexCount(mesh: MeshData): number;
export function meshTriangleCount(mesh: GeneratedMesh): number;
```

`Vec2`, `Vec3` and `Quat` are core's object types (`{ x, y, z }`). A `Vec2` in local XZ (Recipe
areas, avoid shapes, scatter points' API) maps `x → x` and `y → z`; typed-array outputs stay flat
floats.

### 3.2 Builder (`src/mesh/mesh_builder.ts`)

```ts
/** Growable arrays for one part; `build()` copies into tight arrays. */
export class MeshBuilder {
  constructor(options: { family: string; slots?: readonly string[] });
  /** Adds the slot if new; returns its index. More than 255: TAE7910. */
  slot(name: string): number;
  /** Returns the vertex index. shade defaults to 1, sway to 0. */
  vertex(
    position: Vec3,
    normal: Vec3,
    uv: Vec2,
    slot: number,
    shade?: number,
    sway?: number,
  ): number;
  triangle(a: number, b: number, c: number): void;
  /** Two triangles a-b-c, a-c-d. */
  quad(a: number, b: number, c: number, d: number): void;
  /** Appends another part of the same family (transform applied, slots remapped). */
  append(mesh: MeshData, transform?: MeshTransform): void;
  get vertexCount(): number;
  build(): MeshData;
}

export interface MeshTransform {
  readonly position?: Vec3;
  /** Quaternion xyzw; or use rotationY for the common case. */
  readonly rotation?: Quat;
  readonly rotationY?: number; // radians
  readonly scale?: Vec3 | number;
}
```

### 3.3 Primitives (`src/mesh/primitives/`)

Each returns one `MeshData`, pivot bottom-center, smooth normals across bevels, UVs in meters (1 uv =
1 m) so detail recipes stay at constant scale. Bevel sizes default from the bevel table in
`docs/art-style/principles.md` (§2.1); `segments` is the bevel or curve subdivision (TUNED defaults
in `PRIMITIVE_DEFAULTS`).

```ts
export interface PrimitiveBase {
  readonly slot: string;
  readonly family: string;
}
export function roundedBox(
  o: PrimitiveBase & { size: Vec3; radius?: number; segments?: number },
): MeshData;
export function bevelledCylinder(
  o: PrimitiveBase & {
    radius: number;
    height: number;
    bevel?: number;
    radialSegments?: number;
    bevelSegments?: number;
    /** Top radius factor 0..2 (cones, tapered trunks). Default 1. */ taper?: number;
  },
): MeshData;
export function pill(
  o: PrimitiveBase & { radius: number; length: number; segments?: number },
): MeshData;
/** Icosphere displaced by seeded value noise; `noise` is the displacement in units of radius. */
export function blob(
  o: PrimitiveBase & {
    radius: number;
    noise: number;
    seed: Seed;
    detail?: 1 | 2 | 3;
    /** Per-axis stretch. */ stretch?: Vec3;
    flatShaded?: boolean;
  },
): MeshData;
/** Extrudes a simple CCW outline in XZ upwards by `height`, bevelling the top and bottom rims. */
export function extrusion(
  o: PrimitiveBase & {
    outline: readonly Vec2[];
    height: number;
    bevel?: number;
    segments?: number;
  },
): MeshData;
/** Revolves a profile of (radius, y) points around +Y. */
export function lathe(o: PrimitiveBase & { profile: readonly Vec2[]; segments?: number }): MeshData;
```

Invalid sizes (≤ 0, NaN) fail with TAE7910 naming the primitive and the field.

### 3.4 Utilities (`src/mesh/mesh_ops.ts`, `shading.ts`, `mesh_hash.ts`)

```ts
export function transformMesh(mesh: MeshData, transform: MeshTransform): MeshData;
/** Concatenates parts of the same family (TAE7910 otherwise); slot tables are unioned. */
export function mergeMeshes(
  meshes: readonly MeshData[],
  transforms?: readonly (MeshTransform | undefined)[],
): MeshData;
/** Mirrors across the plane through the origin normal to `axis` and flips the winding. */
export function mirrorMesh(mesh: MeshData, axis: "x" | "y" | "z"): MeshData;
/** Simple boolean union of CONVEX parts: merges them and drops every triangle whose three
 *  vertices lie strictly inside another part's convex hull (epsilon 1e-4 m). Non-convex input is
 *  merged as is. This is the only boolean operation (risk note of the milestone). */
export function unionConvex(meshes: readonly MeshData[]): MeshData;
/** Recolors every vertex to one Palette Slot. */
export function setSlot(mesh: MeshData, slot: string): MeshData;
/** Groups parts by family and merges each group; the result has ≤ 4 parts (TAE7910 if more). */
export function groupByFamily(parts: readonly MeshData[]): MeshData[];
export function boundsOf(parts: readonly MeshData[]): { min: Vec3; max: Vec3 };

/** principles.md vertical gradient: shade × (1 + lerp(bottom, top, normalized height)),
 *  default top +0.06, bottom −0.10 (lightness offsets applied as factors on L in render). */
export function applyVerticalGradient(
  mesh: MeshData,
  o?: { top?: number; bottom?: number; minY?: number; maxY?: number },
): MeshData;
/** Cheap vertex AO: darkens vertices near the ground (y < aoHeight) and facing down;
 *  strength 0..1 (default 0.35), multiplies shade. */
export function applyVertexAo(
  mesh: MeshData,
  o?: { strength?: number; aoHeight?: number },
): MeshData;

/** The canonical bytes of a mesh (every array in declaration order, little-endian, slots and
 *  family as UTF-8 with lengths) and their MurmurHash3 x86_32 per 4 KiB block folded into a
 *  16-hex-digit string. Used by hash tests and Bake Metadata. */
export function generatedMeshBytes(mesh: GeneratedMesh): Uint8Array;
export function hashGeneratedMesh(mesh: GeneratedMesh): string;
```

### 3.5 Implementation notes

- Implementation note (B): `MeshTransform` lives in `mesh/affine.ts` and is re-exported from
  `mesh_builder.ts`; `rotationY` applies after `rotation` when both are given.
  `MeshBuilder.append` accepts a part of any family (the builder's family wins; `mergeMeshes`
  checks families). `build()` of a builder that never named a slot gets `["cream"]`, so every
  part has 1..255 slots.
- Implementation note (B): exported helpers beyond the contract: `generatedMesh(parts, sockets)`
  (groupByFamily plus bounds), `applyToyShading` (gradient then AO), `VERTICAL_GRADIENT_DEFAULTS`,
  `VERTEX_AO_DEFAULTS`, `MAX_MESH_SLOTS`, `MAX_MESH_PARTS`, `PRIMITIVE_DEFAULTS` and
  `mergeStaticItems` (`mesh/static_merge.ts`: column-major matrices, normals by the inverse
  transpose, winding flipped for mirroring matrices, one part per family sorted by family).
- Implementation note (B): `validateMeshData` also refuses an empty slot table and an empty
  family; `validateGeneratedMesh` also checks socket normals and finite bounds.
- Implementation note (B): hash folding: the canonical bytes are cut into 4 KiB blocks; two lanes
  start at seeds 0 and 0x9747b28c; per block `a = murmur3(block, a)`, then
  `b = murmur3(block, b ^ a)`; the hash is `hex8(a) + hex8(b)`. Sockets (name, position, normal)
  are part of the canonical bytes; bounds are not (they derive from the parts).
- Implementation note (B): `applyVertexAo`: occlusion = clamp(0.7 × ground + 0.3 × facing down),
  ground = 1 − y / aoHeight, `aoHeight` default 0.3 m. Both shading helpers clamp shade to
  0.5..1.5. `unionConvex` derives each part's hull from its own triangle planes and treats a part as
  convex when every vertex lies behind every plane (1e-4 m).
- Implementation note (B): primitives: `blob` detail 1, 2, 3 = 80, 320, 1 280 triangles;
  `pill.length` is the total height (caps included); `roundedBox` needs `segments` ≥ 2 (2 → 108
  triangles, 3 → 300); `extrusion` accepts either winding and keeps a hard vertical edge at outline
  turns sharper than 50° (`PRIMITIVE_DEFAULTS.creaseDegrees`), `lathe` uses the same rule along its
  profile. Bevel defaults use the smallest bounding-box dimension; Kit Sets pass `bevel`
  explicitly (the 8 % kit-piece row is not chosen automatically).

---

## 4. Seed hierarchy (PROC-03)

`worldSeed → chunkKey → generator → object` on top of core `deriveSeed` (CORE-10, unchanged):

```ts
// packages/procgen/src/seeds/seed_hierarchy.ts
/** deriveSeed(worldSeed, "chunk", chunk.x, chunk.z). */
export function chunkSeed(worldSeed: Seed, chunk: { readonly x: number; readonly z: number }): Seed;
/** deriveSeed(parent, "generator", name). `name` is the Generator name (no version: bumping the
 *  Generator Version must not reshuffle unrelated seeds). */
export function generatorSeed(parent: Seed, generator: string): Seed;
/** deriveSeed(parent, "object", index); index is a safe integer or a Stable ID string. */
export function objectSeed(parent: Seed, index: number | string): Seed;
/** deriveSeed(parent, "step", stepId) for Recipe steps; deriveSeed(parent, "param", name) for
 *  range params (§6.3); deriveSeed(parent, "variant", recipeName, variantIndex) for variants. */
export function stepSeed(parent: Seed, stepId: string): Seed;
export function paramSeed(parent: Seed, param: string): Seed;
export function variantSeed(parent: Seed, recipeName: string, variant: number): Seed;
```

C# (`ToyArtEngine.Server.Generation.SeedHierarchy`, static, public, XML docs): `ChunkSeed(uint
worldSeed, int x, int z)`, `GeneratorSeed(uint parent, string generator)`, `ObjectSeed(uint parent,
long index)`, `ObjectSeed(uint parent, string stableId)`, `StepSeed`, `ParamSeed`, `VariantSeed`,
each a one-line call of `SeedDerivation.DeriveSeed` with the same parts.

Vectors: `schemas/fixtures/seed-hierarchy.json` (`description`, `cases: [{ worldSeed, chunk: {x,
z}, generator, object (number or string), step, param, recipe, variant, chunkSeed, generatorSeed,
objectSeed, stepSeed, paramSeed, variantSeed }]`), at least 24 cases covering seed 0, 1, 42,
4294967295, negative and large Chunk coordinates (±2^25 − 1), non-ASCII Generator names and Stable
ID strings. The TS generator script is the test itself in `--update` mode; both
`seed_hierarchy_test.ts` and `SeedHierarchyTests.cs` read the file (C# links it as
`TestData\seed-hierarchy.json` like `chunk-keys.json`). **Exit criterion 1.**

### 4.1 Implementation notes

- Implementation note (A): the fixture chains its Seeds so one case covers every level:
  `chunkSeed(worldSeed, chunk)`, `generatorSeed(chunkSeed, generator)`,
  `objectSeed(generatorSeed, object)`, `stepSeed(objectSeed, step)`, `paramSeed(stepSeed, param)`,
  `variantSeed(stepSeed, recipe, variant)`. 26 cases; the TS test rewrites the file with
  `deno test -A packages/procgen/src/seeds/ -- --update`, and the C# test project links it as
  `TestData/seed-hierarchy.json`.

---

## 5. Variation helpers (PROC-15)

```ts
// packages/procgen/src/variation/variation.ts
/** base × (1 + uniform(−amount, amount)). */
export function jitterScale(random: SeededRandom, base: number, amount: number): number;
/** Uniform yaw in radians within ±maxDegrees (default 180). */
export function jitterYaw(random: SeededRandom, maxDegrees?: number): number;
/** Tint offset in OKLab terms: dL in ±lightness, dHue in ±hueDegrees. Render applies it per
 *  instance on top of the Palette Slot color. */
export function jitterTint(
  random: SeededRandom,
  lightness: number,
  hueDegrees?: number,
): InstanceTint;
export interface InstanceTint {
  readonly dL: number;
  readonly dHue: number;
}
/** Seeded weighted pick; equal weights when omitted. Empty list: TAE7902. */
export function pickVariant<T>(seed: Seed, variants: readonly T[], weights?: readonly number[]): T;
/** Pitch as a playback-rate factor 2^(±semitones/12); gain as a linear factor of ±dB. For
 *  ambient sound and particle variation (M14 consumes them; particles may adopt them). */
export function jitterPitch(random: SeededRandom, semitones: number): number;
export function jitterGain(random: SeededRandom, decibels: number): number;

/** One instance's variation in one call (scatter and Recipe placement use it). */
export interface VariationOptions {
  readonly yawDegrees?: number; // default 180
  readonly scale?: number; // default 0.15
  readonly lightness?: number; // default 0.04
  readonly hueDegrees?: number; // default 4
}
export function instanceVariation(seed: Seed, options?: VariationOptions): {
  readonly yaw: number;
  readonly scale: number;
  readonly tint: InstanceTint;
};
```

---

## 6. Recipes and Generator Presets (PROC-02, PROC-16)

### 6.1 Document (`src/recipes/recipe_document.ts`, `recipe_format.ts`)

Data Document format `recipe`, `formatVersion: 1`, `fileSuffix: ".recipe.json"`, asset type
**`recipe`** (added to core's `AssetTypeName`; the asset browser shows it with a type glyph and
groups it as "recipe"). Canonical JSON (`formatDocument`); the import pipeline gives each file an
Asset ID and a sidecar like any other document. `deno.json` fmt excludes `**/*.recipe.json`.

```ts
export interface RecipeDocument {
  readonly type: "recipe";
  readonly formatVersion: 1;
  /** `<kind>.<name>`: lower-case kebab segments joined by dots, at least two
   *  (/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/). Equals the file name before ".recipe.json"
   *  (TAE7904). Unique across the engine and the Project (TAE7906). */
  readonly name: string;
  readonly doc: string;
  /** Searchable tags for the editor and the catalog ("tree", "kit", "village"). */
  readonly tags: readonly string[];
  /** Single-Generator Recipe: the Generator name; null for a step Recipe. */
  readonly generator: string | null;
  /** The Generator Version the params were written for; must equal the registered version
   *  (TAE7907). null exactly when generator is null. */
  readonly generatorVersion: number | null;
  /** Another single-Generator Recipe of the same Generator whose params this one starts from;
   *  null for none. Chains resolve root first; a cycle is TAE7908. */
  readonly extends: string | null;
  /** uint32, or null for a Generator Preset (the user supplies the seed). */
  readonly seed: number | null;
  /** Partial params of the Generator (single), validated against its schema after resolution. */
  readonly params: Readonly<Record<string, unknown>>;
  /** Non-empty exactly when generator is null. */
  readonly steps: readonly RecipeStep[];
}

export interface RecipeStep {
  /** camelCase, unique in the Recipe. */
  readonly id: string;
  /** `cosmetic` runs on the client (M11); `critical` runs in C# on the server (M12) and is
   *  refused by the client runtime with TAE7909 unless its output is supplied as input. */
  readonly side: "cosmetic" | "critical";
  readonly generator: string;
  readonly generatorVersion: number;
  readonly params: Readonly<Record<string, unknown>>;
  /** Earlier steps whose output this step reads: `points` (a scatter step) places on those
   *  points; `avoid` adds the footprints of those steps' placed instances to the avoid shapes. */
  readonly input: { readonly points: string | null; readonly avoid: readonly string[] };
  /** What to place on each output point; empty = the step's output is data only. */
  readonly place: readonly RecipePlacement[];
}

export interface RecipePlacement {
  /** A single-Generator Recipe (usually a Generator Preset). */
  readonly recipe: string;
  /** Relative weight (> 0). */
  readonly weight: number;
  /** Distinct meshes generated for this Recipe in this step (1..16, default 4); each point
   *  picks one by its seed, so instances share meshes (instancing). */
  readonly variants: number;
  /** Per-instance variation (§5); absent fields use the defaults. */
  readonly variation: VariationOptions;
}
```

Format validation (`validate` of the format, all problems at once, TAE7904): name pattern and file
name, exactly one of `generator`/`steps`, versions are integers ≥ 1, step ids unique and camelCase,
`input` and `avoid` refer to earlier steps, `place` only on steps whose Generator outputs points
(`decorScatter`), weights > 0, variants 1..16. Generator names and param schemas are checked at
resolution, where the registry is known (§6.3). The JSON Schema `schemas/recipe.schema.json` and
each Project's `content/schemas/recipe.schema.json` are generated from the format.

### 6.2 Library (`src/recipes/recipe_library.ts`)

```ts
/** Resource "recipes": every Recipe the World knows, by name. */
export interface RecipeLibrary {
  /** Adds or replaces (same origin). A different document under a name already registered from
   *  the other origin, or twice from "project" with different Asset IDs: TAE7906. */
  register(document: RecipeDocument, origin: RecipeOrigin): void;
  unregister(name: string): void;
  has(name: string): boolean;
  /** Unknown: TAE7905 with did-you-mean. */
  get(name: string): RecipeDocument;
  /** Sorted by name. */
  list(filter?: { readonly generator?: string; readonly tag?: string }): readonly RecipeSummary[];
  /** The Recipe and every Recipe it reaches (extends, place, Generator recipe params), sorted. */
  closure(name: string): readonly RecipeDocument[];
  /** Changes since creation; bumps on register/unregister (render and editor watch it). */
  readonly revision: number;
}
export type RecipeOrigin = "engine" | "project";
export interface RecipeSummary {
  readonly name: string;
  readonly doc: string;
  readonly tags: readonly string[];
  readonly generator: string | null;
  readonly generatorVersion: number | null;
  readonly origin: RecipeOrigin;
  readonly steps: number;
}
export function createRecipeLibrary(documents?: readonly RecipeDocument[]): RecipeLibrary;
/** The shipped Generator Presets (packages/procgen/presets/*.recipe.json, imported as JSON
 *  modules so workers and tools get them without I/O). */
export const SHIPPED_RECIPES: readonly RecipeDocument[];
```

The Plugin `procgen` registers the `recipe` document format and provides Resources `generators`
(unchanged) and `recipes` (shipped presets). The engine registers the Project's Recipes after the
Asset Manifest loads (§12.2).

### 6.3 Resolution (`src/recipes/resolve_params.ts`)

```ts
export interface ResolvedRecipe {
  readonly name: string;
  readonly generator: string;
  readonly generatorVersion: number;
  readonly seed: Seed;
  /** Complete, validated, defaults filled, ranges sampled, Recipe params resolved. */
  readonly params: Readonly<Record<string, unknown>>;
  /** Resolved Recipes named by the Generator's `recipeParams` (§6.5), by param name. */
  readonly recipes: Readonly<Record<string, ResolvedRecipe>>;
}

/** Resolves a single-Generator Recipe. Order: Generator defaults ← extends chain (root first) ←
 *  the Recipe's params ← overrides. Then every number or integer field whose value is a
 *  [min, max] pair is sampled with SeededRandom(paramSeed(seed, field)) (integers inclusive);
 *  then validateData (TAE7902 listing every problem). seed: the argument, else the Recipe's,
 *  else 0. Generator Version mismatch: TAE7907. Unknown params: TAE7904. */
export function resolveRecipe(
  library: RecipeLibrary,
  generators: GeneratorRegistry,
  name: string,
  options?: { readonly seed?: Seed; readonly overrides?: Readonly<Record<string, unknown>> },
): ResolvedRecipe;
```

A `field.range` param is a value, never sampled. A `[min, max]` pair with `min > max` or outside the
field's bounds is TAE7904.

### 6.4 Running (`src/recipes/run_recipe.ts`, `recipe_output.ts`)

```ts
export interface RecipeInput {
  /** Area in the Entity's local XZ (y is the Z extent), centered on the origin, meters. Default { x: 64, y: 64 }. */
  readonly size: Vec2;
  /** Shapes scatter must avoid (gameplay objects, paths, Kit Grid cells), local XZ. */
  readonly avoid: readonly AvoidShape[];
  /** Outputs of critical steps supplied by the server (M12); absent in M11. */
  readonly critical?: Readonly<Record<string, unknown>>;
}
export type AvoidShape =
  | { readonly kind: "circle"; readonly center: Vec2; readonly radius: number }
  | { readonly kind: "rect"; readonly min: Vec2; readonly max: Vec2 }
  | { readonly kind: "segment"; readonly a: Vec2; readonly b: Vec2; readonly halfWidth: number };

export interface RecipeOutput {
  /** Distinct meshes by key `<recipe>#<variant seed hex>`; sorted by key. */
  readonly meshes: readonly { readonly key: string; readonly mesh: GeneratedMesh }[];
  /** One batch per mesh key, sorted by key. */
  readonly batches: readonly InstanceBatch[];
  /** Data outputs of steps without `place`, by step id. */
  readonly data: Readonly<Record<string, unknown>>;
}
export interface InstanceBatch {
  readonly meshKey: string;
  /** 5 floats per instance: x, y, z (local, meters), yaw (radians), uniform scale. */
  readonly transforms: Float32Array;
  /** 2 floats per instance: dL, dHue (degrees). */
  readonly tints: Float32Array;
  /** Uniform [0, 1) per instance; instances are sorted by rank ascending (§11.4). */
  readonly ranks: Float32Array;
  /** Footprint radius of the mesh in XZ (for avoid), meters. */
  readonly radius: number;
}

/** Runs a Recipe. A single-Generator Recipe that returns a GeneratedMesh gives one mesh and one
 *  batch with one instance at the origin (rank 0); a Generator that returns points places
 *  nothing. A step Recipe runs its steps in order: step seed = stepSeed(seed, step.id); a
 *  placement point i picks its Recipe by weight and its variant by objectSeed(stepSeed, i), and
 *  its variation by instanceVariation(objectSeed(stepSeed, i), placement.variation); variant v of
 *  Recipe r is generated once with variantSeed(stepSeed, r, v). Overrides: "param" (single),
 *  "<stepId>.<param>" (step params), "<recipeName>.<param>" (that Recipe wherever it is placed
 *  inside this one). Critical steps without supplied output: TAE7909. */
export function runRecipe(
  context: { readonly library: RecipeLibrary; readonly generators: GeneratorRegistry },
  name: string,
  options: {
    readonly seed?: Seed;
    readonly overrides?: Readonly<Record<string, unknown>>;
    readonly input?: Partial<RecipeInput>;
  },
): RecipeOutput;
```

The `recipe` Component (`src/recipe_component.ts`, authored, persisted, version 1):

| Field       | Kind                                                                   | Default            | Meaning                                                                                                                                    |
| ----------- | ---------------------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `recipe`    | string                                                                 | `""`               | Recipe name (empty: nothing generated)                                                                                                     |
| `seed`      | integer 0..4294967295                                                  | 0                  | The Recipe seed (the editor sets a random one on drop)                                                                                     |
| `overrides` | record of variant `kind`: `number` / `string` / `boolean` with `value` | `{}`               | Override keys of `runRecipe` (`{ "trees.height": { kind: "number", value: 3.2 } }`); `overridesOf(component)` turns them into plain values |
| `size`      | vec2, m                                                                | `{ x: 64, y: 64 }` | Area for step Recipes; ignored by single-Generator Recipes                                                                                 |
| `avoid`     | enum `auto`, `none`                                                    | `auto`             | `auto`: collect avoid shapes (§11.6); `none`: none                                                                                         |

### 6.5 Generator additions (`src/generator.ts`)

```ts
export interface GeneratorDefinition<F, I, O> {
  // ...M03 fields unchanged...
  /** What run() returns, for runners, render and the catalog. Default "data". */
  readonly output?: "mesh" | "points" | "data";
  /** Names of string params whose value is a Recipe name; the runner resolves each and passes
   *  it in input.recipes (building → its Kit Set). */
  readonly recipeParams?: readonly string[];
}
```

`GeneratorRegistry.list()` entries gain `output`. A Generator with `output: "mesh"` MUST return a
`GeneratedMesh` that passes `validateGeneratedMesh` (the hash test checks it).

### 6.6 Implementation notes

- Implementation note (A): Project Recipe files carry the envelope `id` (`recipe.<kebab of the
  name>`, e.g. `recipe.tree-tall-pine`), because every Data Document format with an `assetType`
  requires one (`loadDocument`, M04). Shipped Generator Presets have no `id` (ADR 0077); the JSON
  Schema makes `id` optional for that reason.
- Implementation note (A): format problems found while loading a file through `loadDocument`
  arrive as TAE7201 listing the problems (how `loadDocument` reports every format's `validate`);
  `validateRecipeDocument` (exported) throws TAE7904 with the same problems, and resolution and
  running throw TAE7904 directly.
- Implementation note (A): placements: `weight` is required; `variants` (default 4) and
  `variation` (default `{}`) may be omitted in a file. Every other key of the document and of
  steps is required. Step Recipes have empty `params` and `extends: null`.
- Implementation note (A): `place` is allowed on a step whose Generator is `decorScatter` **or**
  whose `input.points` names an earlier step. At run time the points come from the step's own
  output when its Generator's `output` is `"points"`, else from `input.points`; anything that is
  not `ScatterPoints` is TAE7904.
- Implementation note (A): the library gained `originOf(name)` (the catalog and the editor need
  one Recipe's origin). `closure` has no Generator registry, so it follows every string param (of
  the Recipe and its steps) whose value names a registered Recipe: a superset of the Generators'
  `recipeParams`, harmless in a job's closure. Registering a document equal to the existing one
  (envelope ignored) from the other origin keeps the existing entry and does not bump `revision`.
- Implementation note (A): Recipes named by `recipeParams` resolve with seed
  `paramSeed(seed, param)`; a loop through them is TAE7908. Step params follow the Recipe param
  rules (ranges sampled with `paramSeed(stepSeed, param)`, unknown params TAE7904, schema TAE7902)
  through the shared `resolveGeneratorParams`.
- Implementation note (A): Generator inputs: a single-Generator Recipe's Generator receives
  `RecipeInput & { recipes }` (the resolved `recipeParams`); a step's Generator receives
  `RecipeStepInput` (`RecipeInput` with the combined avoid shapes, plus `points` when
  `input.points` is set). Placed variants receive the default 64 m area, no avoid shapes and their
  `recipes`. A single-Generator Recipe whose Generator does not output a mesh puts its output into
  `data` under the Recipe name.
- Implementation note (A): avoid footprints of earlier steps are circles of radius
  `footprintRadius(mesh) × instance scale` (`footprintRadius` = the farthest XZ bounds corner from
  the pivot). As specified, a point's Recipe pick, variant and `instanceVariation` all derive from
  `objectSeed(stepSeed, i)`, so an instance's yaw correlates with which Recipe it picked: harmless
  for round props; revisit if a look needs independent yaw.
- Implementation note (A): `overridesOf` and `splitOverrides` live in
  `src/recipes/recipe_overrides.ts`; a key is split at its last dot (Recipe names contain dots,
  params never do).

---

## 7. Generation pool (PROC-04, PERF-07)

```ts
// packages/procgen/src/worker/generation_job.ts
export type GenerationJob =
  | {
    readonly kind: "recipe";
    readonly recipe: string;
    readonly seed: Seed;
    readonly overrides: Readonly<Record<string, unknown>>;
    readonly input: RecipeInput;
    /** library.closure(recipe): the worker builds its own library from these. */
    readonly recipes: readonly RecipeDocument[];
  }
  | {
    readonly kind: "generator";
    readonly generator: string;
    readonly seed: Seed;
    readonly params: Readonly<Record<string, unknown>>;
    readonly input?: unknown;
  }
  /** Merges single-instance meshes into one static batch per family (§11.5). */
  | {
    readonly kind: "merge";
    readonly items: readonly { readonly mesh: GeneratedMesh; readonly matrix: Float32Array }[];
  };

export type GenerationResult =
  | { readonly kind: "recipe"; readonly output: RecipeOutput }
  | { readonly kind: "generator"; readonly output: unknown }
  | { readonly kind: "merge"; readonly parts: readonly MeshData[] };

// packages/procgen/src/worker/generation_pool.ts
export interface GenerationPoolOptions {
  /** Workers. Default min(4, max(1, hardwareConcurrency − 1)); 0 = run inline (tests, headless). */
  readonly size?: number;
  /** Creates one worker. Default: the engine's default worker entry (shipped Generators). */
  readonly createWorker?: () => Worker;
  /** Generators the worker entry has (by name@version). Jobs needing others run inline. */
  readonly workerGenerators?: readonly string[];
  /** For inline runs and to resolve recipe jobs. */
  readonly generators: GeneratorRegistry;
}
export interface GenerationPool {
  /** Queues a job (FIFO within priority; higher priority first, default 0). Rejects with an
   *  AbortError DOMException when the signal aborts or the group is cancelled before the result
   *  is delivered; a worker error rejects with TAE7911 carrying the Generator, seed and cause. */
  run(
    job: GenerationJob,
    options?: {
      readonly signal?: AbortSignal;
      readonly group?: string;
      readonly priority?: number;
    },
  ): Promise<GenerationResult>;
  /** Cancels every queued or running job of the group (a Chunk unload, an Entity despawn). A
   *  running job's result is dropped when it arrives; workers are never terminated for it. */
  cancelGroup(group: string): void;
  /** Jobs queued plus running. */
  readonly pending: number;
  readonly size: number;
  /** Resolves when nothing is pending. */
  whenIdle(): Promise<void>;
  /** Terminates the workers; pending jobs reject with AbortError; later run() fails TAE7911. */
  dispose(): void;
}
export function createGenerationPool(options: GenerationPoolOptions): GenerationPool;
export const MAX_GENERATION_WORKERS = 4;

// packages/procgen/worker.ts (public): the worker side
/** Call once at the top level of a module worker. Registers the shipped Generators plus
 *  `generators`, answers jobs, and transfers every typed-array buffer of a result. */
export function serveGenerationWorker(
  options?: { readonly generators?: readonly Generator[] },
): void;
```

- The default worker is `packages/procgen/src/worker/default_worker.ts` (`serveGenerationWorker()`),
  created by `createDefaultGenerationWorker()` in `src/worker/default_worker_factory.ts` with
  `new Worker(new URL("./default_worker.ts", import.meta.url), { type: "module" })`, so Vite emits it
  as a worker chunk in every app and Game build and Deno runs it as is.
- The Plugin `procgen` provides the Resource **`generationPool`**, a lazy handle:

  ```ts
  export interface GenerationPoolHandle {
    /** Creates the pool on first call (options from createProcgenPlugin), then returns it. */
    get(): GenerationPool;
    /** True once get() has created the pool. */
    readonly started: boolean;
  }
  export function generationPoolOf(world: World): GenerationPoolHandle;
  export function recipesOf(world: World): RecipeLibrary;
  // createProcgenPlugin(options?: { generators?; generationWorker?: () => Worker; generationWorkers?: number })
  ```

  Render and the engine both reach the pool only through this Resource; dispose runs with the
  World's teardown.
- A Game with its own Generators passes `createGame({ generators, generationWorker })`, where
  `generationWorker` is `() => new Worker(new URL("./generation_worker.ts", import.meta.url), {
  type: "module" })` and that file calls `serveGenerationWorker({ generators })`. Without it, jobs
  that need a Game Generator run inline with a one-time TAE7911 warning (level `warn`).
- Messages: `{ id, job }` in, `{ id, result }` or `{ id, error: { code, message, details } }` out;
  ids are integers per pool. Transferables are collected by `collectTransferables(value)` (every
  distinct `ArrayBuffer` under typed arrays in the result).
- Workers start lazily on the first job. Render calls `get()` only when a `recipe` or `kitGrid`
  Component exists (invariant 7).
- `deno test` runs the pool with real Deno module workers (no extra permissions); inline and worker
  results MUST be byte-identical (`hashGeneratedMesh`).

### 7.1 Implementation notes

- Implementation note (A): jobs are posted to workers **without** transferring their buffers (a
  merge job's meshes stay usable by the caller); results transfer every buffer.
- Implementation note (A): default `workerGenerators`: the shipped Generators with the default
  worker; every registered Generator when `createWorker` is given (a Game's own entry is expected
  to serve them all).
- Implementation note (A): inline jobs (size 0, or a Generator the worker lacks) run one at a time
  from a `setTimeout(0)`, so abort, group cancellation and priority order apply to them too. The
  one-time inline warning is TAE7911 at `warn` on the `procgen` logger, once per pool.
- Implementation note (A): a worker that fails with an uncaught error is terminated and replaced;
  its job rejects with TAE7911. A cancelled running job rejects at once but stays in `pending`
  until its worker answers (the worker is busy until then).
- Implementation note (A): `@toyart/procgen/worker` is a second export of the package; Client Sync
  and the template's client `deno.json` accept it (it is a Managed Import).
- Implementation note (integration): the worker half of exit criterion 2 lives in
  `src/generators_worker_hash_test.ts`: every mesh Generator (defaults) and every shipped Generator
  Preset (resolved with `resolveRecipe`), 3 seeds each, hash the same inline and through
  `createGenerationPool({ size: 1 })` with the default worker, and so does a recipe job of a small
  step Recipe (trees and rocks, then a meadow avoiding them).

---

## 8. Shipped Generators and Generator Presets (PROC-06–PROC-09, PROC-11)

All Generators below are new (version 1), registered in `SHIPPED_GENERATORS` next to `cutoutOutline@1`
and `scatterPoints@1`. Each doc comment lists every param with default and range. "≤ 12 tunable
params" (asset-authoring.md) holds for all of them; the grammar `rules` are structure, not a param
count.

| Generator        | Output | Params (default)                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `toyPrimitive@1` | mesh   | `shape` enum `roundedBox`/`cylinder`/`pill`/`blob`/`lathe` (`roundedBox`), `size` vec3 m (`{x:1,y:1,z:1}`), `bevel` 0..0.5 m (0.08), `noise` 0..0.4 (0.1), `slot` (`tomato`), `family` (`vinyl`)                                                                                                                                                                                         |
| `kitPiece@1`     | mesh   | §9.2                                                                                                                                                                                                                                                                                                                                                                                     |
| `building@1`     | mesh   | §10.3                                                                                                                                                                                                                                                                                                                                                                                    |
| `plant@1`        | mesh   | `form` enum `tree`/`bush`/`flower`/`tuft` (`tree`), `height` m 0.1..8 (3), `trunkRadius` m 0.01..0.6 (0.2), `branchLevels` 0..3 (1), `branchAngle` deg 0..80 (35), `canopyShape` enum `round`/`cone`/`puff` (`round`), `canopyCount` 1..8 (3), `canopyRadius` m 0.05..2.5 (1), `canopyNoise` 0..0.3 (0.06), `trunkSlot` (`wood`), `canopySlot` (`canopy`), `accentSlot` (`canopy-light`) |
| `rock@1`         | mesh   | `size` m 0.05..4 (0.8), `count` 1..12 (1), `spread` m 0..3 (0.6), `noise` 0..0.4 (0.15), `chunkiness` 0..1 (0.5), `squash` 0.3..1 (0.75), `flatShaded` (false), `slot` (`pebble-blue-gray`), `family` (`clay`)                                                                                                                                                                           |
| `decorScatter@1` | points | `minDistance` m 0.1..20 (1), `density` 0..1 (1), `clumping` 0..1 (0), `clumpScale` m 1..64 (8), `margin` m 0..10 (0.5), `maxPoints` 1..20000 (5000)                                                                                                                                                                                                                                      |

Plants: trunks and branches are `wood` (sway 0 at the base rising to 0.3 at branch tips), canopies
`felt` (sway 0.4..1 by height); `tuft` is a cluster of 3–7 tapered blades, `felt`, sway 0 at the root
and 1 at the tip; toy proportions (thick trunks: trunk radius ≥ 6 % of height for trees, round
canopies). Flowers use `accentSlot` for petals. Rocks are `blob`s with facets quantized by
`chunkiness`, squashed in Y, clustered by `count` within `spread`; `flatShaded` duplicates vertices
per face. Scatter output:

```ts
export interface ScatterPoints {
  /** 2 floats per point, local XZ, meters, Poisson-disc (Bridson, k = 30) within size − margin. */
  readonly positions: Float32Array;
  /** Uniform [0, 1) per point from the point's seed; density thins by rank. */
  readonly ranks: Float32Array;
}
```

`decorScatter` reads `RecipeInput` as its input: points inside an avoid shape (expanded by
`minDistance / 2`) are removed; `density < 1` keeps the points with rank < density; `clumping > 0`
keeps a point only where seeded value noise at `clumpScale` exceeds `clumping` (soft threshold).
Point order is deterministic (generation order).

Shipped Generator Presets (`packages/procgen/presets/`; colors are Palette Slots of both shipped
Style Presets; a missing slot falls back per M03):

| Name                                                     | Generator      | Look                                                                  |
| -------------------------------------------------------- | -------------- | --------------------------------------------------------------------- |
| `tree.round-oak`, `tree.lollipop`, `tree.cone-fir`       | `plant`        | 2.8–4.2 m; round stacked canopy; single ball; stacked cones           |
| `bush.round`, `flower.daisy`, `grass.tuft`               | `plant`        | 0.6–1.1 m bush; 0.25 m flower; 0.18–0.3 m tuft                        |
| `rock.boulder`, `rock.pebble-cluster`, `rock.flat-stone` | `rock`         | 1–1.6 m; 5–9 pebbles; low flat stone                                  |
| `kit.hedge`, `kit.picket-fence`, `kit.stone-wall`        | `kitPiece`     | `line` tiling; felt hedge; wood fence; clay stone wall                |
| `kit.stone-path`, `kit.grass-floor`, `kit.wood-floor`    | `kitPiece`     | `area` tiling                                                         |
| `kit.cottage`                                            | `kitPiece`     | walls, roof and floor pieces used by houses (`none` tiling)           |
| `kit.ramp`, `kit.stairs`                                 | `kitPiece`     | `none` tiling, rotated by the brush                                   |
| `house.cottage`, `house.tower`, `bridge.plank`           | `building`     | 3×3 m gable cottage; 2×2 m three-floor tower, cone roof; plank bridge |
| `scatter.meadow`                                         | `decorScatter` | grass and flowers spacing (`minDistance` 0.35, clumping 0.3)          |

### 8.1 Implementation notes

- Implementation note (B): `plant`: tufts take `canopyCount ± 1` blades clamped to 3–7, every third
  blade in `accentSlot`. Flowers use `trunkSlot` for the center, `canopySlot` for stem and leaves,
  `accentSlot` for petals (5–8 by `canopyCount + 3`). Tree canopies alternate `canopySlot` and
  `accentSlot` for a two-tone look. Bush sway is 0.2..0.6.
- Implementation note (B): `rock`: chunkiness picks the icosphere detail (> 0.66 → 1, > 0.33 → 2,
  else 3; one less above 4 rocks) and strengthens the displacement by up to 60 %; no separate
  quantization step. Rocks sink 6 % of their height into the ground, so `bounds.min.y` is slightly
  negative.
- Implementation note (B): `decorScatter`: `margin` applies on every side (area = size − 2 ×
  margin). Clumping keeps a point when noise01 > clumping + (u − 0.5) × 0.2, with `u` the point's
  second random number. A point's random stream is `SeededRandom(objectSeed(seed, i))`, its first
  float the rank. Poisson sampling stops at 200 000 points (`POISSON_HARD_LIMIT`); `maxPoints` keeps
  the lowest ranks.
- Implementation note (B): `toyPrimitive`'s `lathe` is a fixed spinning-top profile scaled to
  `size`; `noise` applies to `blob` only.
- Implementation note (B): presets name only Palette Slots present in **both** shipped Style
  Presets (the preset tests enforce it, on the resolved params and on every generated mesh's slot
  table): `tree.*` use `felt-grass` and `mint` instead of the Generator defaults `canopy` and
  `canopy-light` (diorama only), and roofs use `tomato` and `sky-blue` instead of `clay-red`.
  `bridge.plank` is 1.6 × 4 m.
- Implementation note (B): triangle budgets enforced by `generators_hash_test.ts`
  (asset-authoring.md, high quality): trees 900–5 000 (a cone fir is three smooth cones, ~1 080,
  below the 1 500 guideline on purpose), bushes 300–3 000, flowers 100–1 500, grass tufts 8–100
  (instanced by the ten thousand), rocks 80–3 000, Kit pieces 12–1 200 for every piece kind and
  sides 0/5/7/15, buildings and the bridge 3 000–10 000.

---

## 9. Kit Pieces, Kit Sets, auto-tiling and Kit Grids (PROC-06)

### 9.1 Kinds and sides (`src/kit/kit_piece_kinds.ts`)

```ts
export const KIT_PIECE_KINDS = [
  "floor",
  "wall",
  "corner",
  "ramp",
  "stair",
  "roof",
  "fence",
  "path",
] as const;
export type KitPieceKind = typeof KIT_PIECE_KINDS[number];
export type KitTiling = "area" | "line" | "none";
/** Sides bit mask in grid space: north (−Z) 1, east (+X) 2, south (+Z) 4, west (−X) 8. */
export const SIDE_NORTH = 1, SIDE_EAST = 2, SIDE_SOUTH = 4, SIDE_WEST = 8;
```

Meaning of `sides`: for `area` pieces (`floor`, `path`) a set bit is a **neighbour present** (that
edge is inner, unbevelled); for `line` pieces (`wall`, `fence`) a set bit is a **connection** (an arm
from the cell center to that edge). `corner` is a `wall` with two adjacent arms, kept as a kind for
hand placement. `ramp`, `stair`, `roof` ignore `sides` and are rotated by the cell's `rotation`.

### 9.2 `kitPiece@1` params

`piece` (enum, `floor`), `tiling` (enum, `area`; read by the auto-tiler, not by the mesh), `sides`
0..15 (0), `opening` enum `none`/`door`/`window` (`none`; walls only), `cellSize` m 0.5..4 (1),
`height` m 0.05..4 (floor 0.2; wall 1.2 by presets), `thickness` m 0.05..1 (0.25), `bevel` m 0..0.2
(0.05), `variant` 0..3 (0; small seeded shape variation), `mainSlot` (`pebble-blue-gray`), `trimSlot`
(`wood`), `family` (`clay`). Pivot: bottom center of the cell; the piece fits `cellSize` exactly
(asset-authoring.md grid rule). Triangle budget: 200–1 200 per piece (Kit block budget).

### 9.3 Sockets (`src/kit/kit_sockets.ts`)

Every piece returns sockets `north`, `east`, `south`, `west` (edge midpoints at half height, normals
outwards) and `top`, `bottom` (center of the top and bottom faces). Walls with an `opening` add
`opening`. The grammar's `attach` uses socket names (§10.2).

### 9.4 Auto-tiling (`src/kit/auto_tile.ts`)

```ts
export interface KitCellKey {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}
/** Pure: for each cell, the sides mask from its 4 neighbours in the paint plane at the same
 *  height layer (xz: ±x, ±z at equal y; xy: ±x, ±y at z = 0, where "north" is +y).
 *  `none` tiling returns 0 for every cell. Output order = input order. */
export function autoTile(
  cells: readonly KitCellKey[],
  plane: "xz" | "xy",
  tiling: KitTiling,
): Uint8Array;
/** Classification for tests and the editor's status line. */
export function tileShape(
  sides: number,
  tiling: KitTiling,
):
  | "isolated"
  | "end"
  | "straight"
  | "corner"
  | "tee"
  | "cross" // line
  | "single"
  | "edge"
  | "outerCorner"
  | "strip"
  | "peninsula"
  | "center"; // area
```

For a filled 20 × 20 `area` rectangle: 4 `outerCorner`, 72 `edge`, 324 `center` cells. For its
outline painted with a `line` Kit Set: 4 `corner` and 72 `straight` cells. **Exit criterion 5.**

### 9.5 `kitGrid` Component (`src/kit/kit_grid_component.ts`; authored, persisted, version 1)

| Field         | Kind                                                                                                    | Default | Meaning                                                        |
| ------------- | ------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------- |
| `kit`         | string                                                                                                  | `""`    | Kit Set name (a `kitPiece` Generator Preset)                   |
| `plane`       | enum `xz`, `xy`                                                                                         | `xz`    | Paint plane in the Entity's local frame                        |
| `cellSize`    | number m, 0.25..8                                                                                       | 1       | Grid cell size (Storybook X/Y 0.5 m is a valid value)          |
| `layerHeight` | number m, 0.1..8                                                                                        | 0.5     | Height step between `y` layers (xz only)                       |
| `seed`        | integer                                                                                                 | 0       | Variant seed: cell variant = `objectSeed(seed, "x,y,z")` mod 4 |
| `cells`       | list of object `{ x, y, z: integer; piece: enum ("auto", ...KIT_PIECE_KINDS); rotation: integer 0..3 }` | `[]`    | Occupied cells, sorted by (y, z, x), unique (TAE7913)          |

`piece: "auto"` uses the Kit Set's `piece` param; `rotation` is in quarter turns about the plane
normal and applies to `none` tiling and to explicit `ramp`/`stair`/`roof` pieces. Cell coordinates
are in `[-4096, 4095]` (TAE7913). Cell world position = Entity transform × (x·cellSize,
y·layerHeight, z·cellSize) for `xz`, × (x·cellSize, y·cellSize, 0) for `xy`. Painted Kit Pieces live
in the Level; Edit Layer Kit Piece ops stay deferred (M13).

### 9.6 Implementation notes

- Implementation note (B): `kitPiece@1` params live in `src/kit/kit_piece_params.ts`
  (`KIT_PIECE_PARAMS`, `KIT_OPENINGS`, `KitPieceParams`). Pieces are one part in the Kit Set's
  family (trim uses `trimSlot` in the same family).
- Implementation note (B): `variant` 0 is the plain shape; 1..3 jitter path stones, fence pickets
  and posts and isolated wall pillars (seed `deriveSeed(seed, "variant", variant)`). Floors, walls
  with neighbours, ramps, stairs and roofs do not vary, so tiled neighbours always meet.
- Implementation note (B): a `ramp` is a bevelled wedge of ~40 triangles, below the Kit block
  budget's 200 lower bound; every piece stays at or under 1 200. Straight walls use 2 bevel
  segments (108 triangles) so a three-floor tower stays under the building budget.
- Implementation note (B): roof pieces rise from the south edge towards north with pitch
  atan(height / cellSize) and are shortened so the tilted slab stays inside the cell. `corner` uses
  the given sides mask when it is two adjacent arms, else north + east. Walls with an `opening` are
  always straight east-west walls (ends flush); doors have a trim panel and lintel trim, windows a
  lintel and sill trim (no side frames: triangle budget).
- Implementation note (B): `src/kit/kit_cells.ts` adds `compareKitCells`, `sortKitCells` and
  `validateKitCells` (TAE7913 for duplicates, range, order and the 65 536 cell cap), exported for
  the editor and render. `autoTile`'s `xy` plane compares neighbours at the same `z` (always 0 in
  practice); `tileShape` treats `none` like `line`.

---

## 10. Building grammar (PROC-07)

### 10.1 Shapes and rules (`src/grammar/grammar_rules.ts`)

A shape is an axis-aligned scope `{ symbol, min: Vec3, size: Vec3, index, count }` in building
space (meters, +Z front). Evaluation starts with one shape `Lot` (`min` = (−width/2, 0, −depth/2),
size (width, 0, depth)) and rewrites shapes breadth-first until only terminals remain.

```ts
/** A number, or the name of a numeric building param ("floorHeight"), or "<n>r" (relative
 *  weight, split only). */
export type GrammarSize = number | string;
export type GrammarRule =
  | {
    readonly symbol: string;
    readonly weight?: number;
    readonly op: "extrude";
    readonly height: GrammarSize;
    readonly then: string;
  }
  | {
    readonly symbol: string;
    readonly weight?: number;
    readonly op: "split";
    readonly axis: "x" | "y" | "z";
    readonly parts: readonly { readonly size: GrammarSize; readonly then: string | null }[];
  }
  | {
    readonly symbol: string;
    readonly weight?: number;
    readonly op: "repeat";
    readonly axis: "x" | "y" | "z";
    readonly size: GrammarSize;
    readonly then: string;
  }
  | {
    readonly symbol: string;
    readonly weight?: number;
    readonly op: "attach";
    /** A Kit Piece kind from the building's Kit Set, or a toy part. */
    readonly piece: KitPieceKind | "door" | "window" | "chimney";
    /** Where: every outer vertical face, one face, the top or the bottom of the scope. */
    readonly at: "faces" | "front" | "back" | "left" | "right" | "top" | "bottom";
    /** Optional follow-up symbol for the attached piece's scope (e.g. a chimney on a roof). */
    readonly then?: string;
  };
```

- `extrude` sets the scope height. `split` cuts along an axis: absolute sizes first, the rest
  shared by relative weights; `then: null` leaves a gap. `repeat` fits `floor(extent / size)` (at
  least 1) equal parts stretched to fill. `attach` emits Kit Pieces on the scope: `faces` places
  wall pieces along each outer face (one per `cellSize`), `top` places roof pieces (a gable roof is
  two rows of `roof` pieces rotated toward each other), `door`/`window` are walls with an
  `opening`.
- Several rules for one symbol: one is picked by `weight` (default 1) with the shape's seed
  (`objectSeed(seed, shapeIndex)`). A symbol with no rule is a terminal and emits nothing.
- Limits: depth ≤ 16, shapes ≤ 4096 (TAE7912 names the symbol and the limit); unknown param
  names and non-positive sizes are TAE7912.

### 10.2 Output

The building Generator merges every attached piece (from `kitPiece` meshes with the resolved Kit Set
params) with `groupByFamily` into ≤ 4 parts (PERF-06: one house is ≤ 4 draw parts) and returns
sockets `door` (front door position) for later gameplay use.

### 10.3 `building@1` params

`width` m 1..12 (3), `depth` m 1..12 (3), `floors` 1..4 (1), `floorHeight` m 0.8..3 (1.2), `roof` enum
`gable`/`flat`/`cone` (`gable`), `roofPitch` deg 15..60 (35), `kit` (Recipe name, `kit.cottage`;
listed in `recipeParams`), `windowChance` 0..1 (0.5), `chimney` boolean (true), `wallSlot`
(`cream`), `roofSlot` (`clay-red`), `trimSlot` (`wood`); plus `rules` (list of `GrammarRule`
objects, default: the cottage grammar). `house.cottage`, `house.tower` and `bridge.plank` differ
only in params and rules (no code per building type).

### 10.4 Implementation notes

- Implementation note (B): `GrammarSize` in a preset is a string (`"1.2"`, `"floorHeight"`,
  `"1r"`): core's field schema has no number-or-string field, so `rules` declares sizes as
  strings. The TS type and `evaluateGrammar` still accept numbers. A split gap is a part whose
  `then` is absent, null or `""` (the params schema declares `then` as an optional string, so
  presets omit it).
- Implementation note (B): `attach` with `then` continues on the **same** scope for every `at`, so
  one scope chains several attaches (roof, then chimney, then storeys). Chimney placement uses the
  roof the building placed, not the scope.
- Implementation note (B): sizes may name `width`, `depth`, `floors`, `floorHeight`, `roofPitch`,
  `windowChance`, `totalHeight` (floors × floorHeight), and the Kit Set's `cellSize` and
  `thickness`. Rule choice uses `SeededRandom(objectSeed(seed, shape.id))`; shape ids are creation
  order, the Lot is 0.
- Implementation note (B): attachments: `wall` at a face puts one wall per cell along it, each a
  window with chance `windowChance`; `door` puts a door into the middle cell of its face; `window`
  makes every cell of its face a window; `floor` and `path` put one slab (≤ 0.15 m) under the whole
  scope; `fence` runs along its faces at 0.6 m (or the Kit Set's height for a fence Kit Set);
  `roof` places the building's `roof` kind; other pieces fill the scope footprint. Only the first
  door socket is returned.
- Implementation note (B): without `input.recipes.kit` (a direct `generators.run`) the building
  looks the Kit Set up in `SHIPPED_RECIPES` (extends merged, ranges at their minimum), else uses the
  kitPiece defaults. `runRecipe`, the pool and bakes always pass the resolved Kit Set.

---

## 11. Render: generated content, instancing, static batches, density (REN-18, PERF-06, PROC-11)

### 11.1 Systems (`packages/render/src/backend/generated/generated_content.ts`)

Render owns two derived-state managers driven by Components (data-first):

- **Recipe content:** for each Entity with `transform` + `recipe`, a job `{ kind: "recipe" }` is
  submitted with `group = "entity:<uid>"`. A change of `recipe` (any field), of the library
  revision for a Recipe in its closure, or of its avoid shapes cancels the group and resubmits
  after `REGENERATE_DEBOUNCE_MS` (100 ms, TUNED). Despawn cancels the group and releases batches.
  Transform changes move the batches; they never regenerate.
- **Kit Grid content:** for each Entity with `transform` + `kitGrid`, cells are auto-tiled on the
  main thread (cheap), each distinct `(kit, piece, sides, opening, variant)` is a mesh key
  generated once through the pool (`{ kind: "generator", generator: "kitPiece" }`, shared across
  Entities and cached by key until no Entity uses it), and every cell is an instance. A cell edit
  re-tiles only the edited cells and their 4 neighbours.

### 11.2 Geometry and materials (`generated_geometry.ts`, `palette_colors.ts`)

- `MeshData` → `BufferGeometry` with attributes `position`, `normal`, `uv`, `color` (vec3: the
  Palette Slot color × shade, linear), `sway` (float) and `outlineNormal` (= normal; M03 attribute
  set rule). Arrays from the worker are used without copying, except `color`, which is computed.
- Colors come from the active Palette Vector; a palette change (Style Preset change, blend, zone)
  recomputes `color` for live generated geometries, sliced by the apply budget. Unknown slots use
  M03's fallback and warn once per slot.
- Material: the toy material gains a **`generated`** attribute-set variant: `vertexColors` on, base
  color = vertex color × the Family's tint, plus the sway and fade vertex stage (§11.3); instanced
  and non-instanced variants. Program count stays within the M03 budgets for every Reference
  Level (they contain no generated content); the generated variants add at most 2 programs per
  Material Family in use (test in `generated_materials_test.ts`).

### 11.3 Instancing, sway, tint, fade (`instanced_batches.ts`, `generated_vertex.ts`)

- One `InstancedMesh` per (mesh key, part) per owning Entity; `instanceMatrix` from the 5-float
  transforms (yaw about +Y, uniform scale) composed with the Entity transform; per-instance
  attributes `instanceTint` (vec2 dL, dHue applied in OKLab in the fragment stage) and
  `instancePhase` (float, from the rank).
- Sway (TSL, vertex stage): offset along the wind direction `windDir` (uniform, XZ, default
  (0.8, 0.6)) = `sway × windStrength × sin(2π·tickTime / windPeriod + instancePhase·2π)`, with
  `windStrength` 0.06 m and `windPeriod` 3.5 s (TUNED, `WIND_DEFAULTS`); `tickTime` is the existing
  `toyart_tickTime` uniform (deterministic, no wall clock). CPU reference `generatedSway()` for tests.
- Distance fade: instances scale to 0 between `fadeStart = 0.8 × cull` and `cull =
  LAYER_CULL_DISTANCE.decor × drawDistanceScale` from the camera (vertex stage); non-instanced
  static batches use normal culling.
- Kit Grid instances do not sway (their meshes have `sway = 0`) and do not fade.

### 11.4 Density (PROC-11)

Quality Presets gain **`decorDensity`**: low 0.25, medium 0.6, high 1.0 (`qualitySettings`,
`docs/art-style` Quality table). Batches from `decorScatter` placements keep their instances sorted
by rank; render sets `count = upperBound(ranks, decorDensity)`. Changing the Quality Preset only
changes `count` (no regeneration, no new buffers). Single-Generator Recipes and Kit Grids ignore
density. Felt tufts keep `scatterDensity` (M03 values unchanged, so Visual Baselines do not move).

### 11.5 Static batches (PERF-06, `static_batches.ts`)

A mesh key with exactly one instance in a Chunk (most houses and boulders of a village) is not
instanced: render queues it for the Chunk's static batch, keyed by (Chunk Key, Material Family). A
`{ kind: "merge" }` job merges all items of the key into one part (in the worker) and the batch
replaces the previous one when it arrives. Rebuilds are debounced by `REGENERATE_DEBOUNCE_MS`.
Draw calls of a village: one per (instanced mesh key, part) + one per (Chunk, family) static batch.

### 11.6 Avoid shapes (`recipe.avoid = "auto"`)

Render collects, in the Recipe Entity's local XZ: a circle per Entity with a `collider` Component
or a `spawnPoint` within the area (radius = the collider's XZ bounding radius, else 1 m), a rect per
Kit Grid cell of an `area` Kit Set whose `piece` is `path` or `floor` (paths), and a rect per Kit
Grid cell of a `line` Kit Set (walls). Its own generated content is never an avoid shape.

### 11.7 Apply budget and stats

- `apply_queue.ts`: results enter a FIFO; each Frame applies results until
  `GENERATION_APPLY_BUDGET_MS` (4 ms, measured with `performance.now()` outside the Simulation)
  is spent; one result is split into slices of at most `GENERATION_APPLY_VERTICES` (65 536, TUNED)
  vertices for color computation, so no single slice exceeds the budget by much.
- `RenderStats` gains `generated: { batches, instances, visibleInstances, staticBatches,
  pendingJobs, appliedJobs }`; `renderInfo()` exposes it.

---

## 12. Engine wiring, `game.generation`, Kit Grid colliders

### 12.1 Options

```ts
// packages/engine/src/game_options.ts (additions)
/** Worker factory for Games with their own Generators (§7). */
readonly generationWorker?: () => Worker;
/** Pool size override; 0 runs generation inline (headless default). */
readonly generationWorkers?: number;
```

Headless Games (`headless: true`) default to `generationWorkers: 0`.

The engine passes `generators`, `generationWorker` and `generationWorkers` to `createProcgenPlugin`.
Render registers a Resource **`generatedContent`** (`{ whenIdle(): Promise<void>; stats():
GeneratedContentStats }`, stats = `RenderStats.generated`) when it runs; `game.generation.whenIdle()`
waits for the pool and, when present, for `generatedContent`.

### 12.2 Project Recipes

At start, after the Asset Manifest loads, the engine loads every manifest entry of type `recipe`
(document loader) and registers it in `recipes` with origin `project`; a document that fails
validation logs its TAE code and is skipped. On a content change in development
(`toyart:content-changed`) changed Recipes are re-registered; render regenerates the Entities whose
closure contains them.

### 12.3 `game.generation`

```ts
export interface GenerationFacade {
  /** The Resources (also reachable as game.world resources). */
  readonly recipes: RecipeLibrary;
  /** Runs a Recipe through the pool (or inline) and returns its output. */
  run(
    recipe: string,
    options?: {
      seed?: Seed;
      overrides?: Record<string, unknown>;
      input?: Partial<RecipeInput>;
      signal?: AbortSignal;
    },
  ): Promise<RecipeOutput>;
  /** Resolves when no job is pending and no result waits to be applied. */
  whenIdle(): Promise<void>;
  /** { pool size, pending, applied, batches, instances }. */
  stats(): GenerationStats;
}
```

Automation (`window.__toyart`, automation builds only): `generation.whenIdle()`,
`generation.stats()`.

### 12.4 Kit Grid colliders (`kit_grid_colliders.ts`)

For each `kitGrid` Entity the engine keeps runtime (never saved) child Entities with `rigidBody {
type: "fixed" }` and box `collider`s: cells of `line` Kit Sets and `none` pieces get a box of the
piece's footprint and height; `area` cells merge into one box per row run of the same height layer
(greedy along x). Colliders update with the cells; they exist in Edit Mode and Play. Physics
Components only; the physics package is unchanged.

---

## 13. Editor: Kit brush, Recipe drop, overrides, bake (EDT-09)

### 13.1 Kit brush (`src/kit_brush/`)

- An `EditorTool` `kitBrush` (toolbar button "Kit brush", shortcut `B`) and a left-dock panel
  "Kit Pieces": Kit Set list (`recipes.list({ generator: "kitPiece" })`), mode `paint`/`erase`
  (hold `Alt` to erase while painting), piece override (`auto` or a kind), rotation (`R` cycles
  quarter turns), height layer (`[` and `]`, shown in the panel).
- Plane: `xz` at `y = layer × layerHeight` for `topDown` and `full3d`; `xy` at the active depth
  layer (`ui.layerDepth`, EDT-25) for `sideScroller`. The cell under the pointer comes from the
  screen ray (`renderer.screenRay`) intersected with that plane (`brush_plane.ts`), never from
  picking scene geometry. A hover preview outlines the target cell (screen-space SVG, M08 gizmo
  style).
- The grid Entity: the brush paints into the Level's `kitGrid` Entity with the same `kit` and
  `plane` (and, for `xy`, the same depth layer); if none exists, the first stroke creates one at
  the origin (or at the layer depth) with id `allocateStableId(world, "kit-<kit name>")`.
- A stroke (pointer down → up) is **one undo step** (`commands.beginGesture("Paint Kit
  Pieces")`): a mergeable `setKitCellsCommand(uid, added, removed)` that keeps `cells` sorted and
  unique; dragging fills cells along the pointer path (Bresenham between samples). Erase removes
  cells. An empty grid after erase is kept (undo restores cells, not Entities).
- Saving writes the `kitGrid` Component with the Level (no save changes). **Exit criterion 5**:
  painting a 20 × 20 area auto-tiles (render state checked through `renderInfo().generated` and the
  auto-tile classification of the saved cells), undo restores the previous cells in one step, and
  the saved Level document contains the cells.
- Test hook: `window.__toyart.editor.kitBrush()` → `{ kit, mode, layer, plane, lastCells }`.

### 13.2 Recipes in the asset browser

Recipe Assets (project) and the shipped Generator Presets (listed under "Engine Recipes") appear in
the asset panel with tags; dragging one into the viewport spawns `{ transform, recipe: { recipe:
name, seed: <random uint32>, overrides: {}, size: { x: 64, y: 64 } } }` at the drop point (one command).

### 13.3 Overrides inspector (`src/recipes/overrides_editor.tsx`)

A `FieldEditor` for `recipe.overrides` lists the Recipe's tunable params: for a single-Generator
Recipe its Generator's fields; for a step Recipe each step's fields and each placed Recipe's fields
(grouped "Step <id>" and "<recipe name>"). The value shown is the resolved one; changing it writes
the override key (§6.4) through a mergeable `setFieldCommand`; "Reset" removes the key. Render
regenerates after the debounce, so instances update while dragging a slider.

### 13.4 Bake command

Palette command "Bake Recipe to GLB" for a selected `recipe` Entity with a single-Generator Recipe:
runs it, writes the GLB (§14.2) and uploads it with `projectAssets.upload` (M08 §14) as
`<recipe name>-<seed>.glb`; offline or signed out it shows TAE9608's message. Step Recipes are
refused with a hint (bake their placed Recipes one by one).

---

## 14. Tools: preview, bake, catalog, schemas (DEV-24, PROC-17, PROC-16)

### 14.1 `deno task procgen:preview` (`tools/procgen/preview.ts`, ADR 0081)

```text
deno task procgen:preview <generator-or-recipe> [--seed 42] [--count 9] [--style diorama|storybook]
                          [--size 256] [--out apps/sandbox/e2e/out/procgen] [--glb] [--project <dir>]
deno task procgen:preview --all [--out <dir>]      one sheet per shipped (and --project) Recipe
```

- Argument: a Recipe name (shipped or the Project's) or a Generator name (default params).
- `count` cells in a near-square grid of `size` px; cell i uses `objectSeed(seed, i)`. Each mesh is
  framed by its bounds from a fixed 3/4 view (yaw 45°, pitch 30°, orthographic), drawn by
  `rasterize.ts`: z-buffered triangles, vertex colors from the Style Preset palette × shade, a 3-band
  toon ramp on N·L with the preset's key light direction, a 1 px darker silhouette edge from depth
  discontinuities, background `warm-paper` slot. Deterministic: same input → same PNG bytes.
- Writes `<out>/<name>.png` and `<out>/<name>.json` (`{ name, generator, generatorVersion, seeds,
  triangles, hashes }`); `--glb` also writes one GLB per seed (§14.2). Step Recipes are previewed as
  a top view of their output (instances as their meshes), one cell per seed.
- CI: `deno task ci` runs `procgen:preview --all --out apps/sandbox/e2e/out/procgen` and the CI
  `deno` job uploads the folder as artifact `procgen-previews`. **Exit criterion 2 (second half).**

### 14.2 GLB bake (`packages/procgen/src/bake/`, `tools/procgen/bake.ts`)

```ts
/** Writes a GLB: one node, one mesh, one primitive per (family, slot) with POSITION, NORMAL,
 *  TEXCOORD_0, COLOR_0 (shade as RGB, linear) and uint32 indices; one material per primitive with
 *  extras.toyart { family, color: <Palette Slot> } (asset-authoring.md); metalness 0, roughness 1;
 *  asset.extras.toyart.bake = metadata. Deterministic bytes. */
export function writeBakedGlb(mesh: GeneratedMesh, metadata: BakeMetadata): Uint8Array;
export interface BakeMetadata {
  readonly recipe: string;
  readonly generator: string;
  readonly generatorVersion: number;
  readonly seed: Seed;
  /** The resolved params (after ranges and overrides). */
  readonly params: Readonly<Record<string, unknown>>;
  /** The Recipe documents in its closure, so a bake regenerates without the Project. */
  readonly recipes: readonly RecipeDocument[];
  /** hashGeneratedMesh of the baked mesh. */
  readonly meshHash: string;
  readonly procgenVersion: string;
}
/** Reads asset.extras.toyart.bake; TAE7914 when missing or malformed. */
export function readBakeMetadata(glb: Uint8Array): BakeMetadata;
/** Regenerates from the metadata and compares hashes. */
export function verifyBake(
  glb: Uint8Array,
  generators: GeneratorRegistry,
): { readonly ok: boolean; readonly expected: string; readonly actual: string };
```

```text
deno task procgen:bake <recipe> --seed N [--override key=value ...] --out <path>.glb [--project <dir>]
deno task procgen:bake --verify <path>.glb      exit 0 when it regenerates identically, else 1 (TAE7914)
```

A baked GLB placed under a Project's `content/source/` imports with `deno task assets:import` (mesh
rules pass; the test bakes `house.cottage` and `tree.round-oak` and imports them in a temp
Project). **Exit criterion 7.**

### 14.3 Catalog and schemas

- `EngineCatalogDocument` gains `recipes: { name, doc, tags, generator, generatorVersion, steps,
  origin }[]` (shipped, sorted), and `generators[]` entries gain `output`. The project catalog
  (`deno task catalog --project <dir>`) lists shipped plus the Project's Recipes (scanned from
  `*.recipe.json` under the content folder with the document loader). The catalog format version
  and schema are bumped accordingly. **Exit criterion 6**: a test copies a minimal Project to a temp
  folder, adds `tree.tall-pine.recipe.json` (`extends: "tree.cone-fir"`), and finds it in the
  project catalog; the same file is committed in `apps/sandbox/content/recipes/`.
- `tools/schemas.ts`: `FORMAT_SCHEMA_FILES.recipe = "recipe.schema.json"`; `projectSchemaFiles`
  also writes `content/schemas/recipe.schema.json`. `deno task codegen` regenerates all.
- New tasks in the root `deno.json`: `procgen:preview`, `procgen:bake`.

### 14.4 Implementation notes

- Implementation note (B): `readBakeMetadata(glb, file = "GLB")` takes an optional file name for
  the TAE7914 message. The metadata object is written with sorted keys; each primitive's material
  is named `<family>_<slot>`, matching the importer's name-prefix fallback. Also exported:
  `regenerate(metadata, generators)`.
- Implementation note (integration): `regenerate` (and so `verifyBake`) builds a Recipe library
  from `metadata.recipes` and resolves each `recipeParams` Recipe with `resolveRecipe` and seed
  `paramSeed(seed, param)`, exactly as a Recipe run does, so Kit Sets with `[min, max]` ranges
  regenerate identically (`bake_test.ts` covers it). A Recipe missing from the closure or a
  Generator Version mismatch is TAE7914.
- Implementation note (A): `engineCatalog` is format version 2 with a migration from 1 (adds
  `recipes: []` and `generators[].output: "data"`); a v1 test document lives in
  `packages/engine/testdata/catalog/`. The engine catalog has no JSON Schema file, so the schema
  bump is the format version only. `tools/catalog.ts` exports `projectRecipes`.
- Implementation note (A): the exit-criterion-6 test writes a minimal Project (a Project Definition
  and `content/recipes/tree.tall-pine.recipe.json`) to a temp folder and calls `projectCatalog`.
  The catalog lists Recipes without resolving `extends`. Committing
  `apps/sandbox/content/recipes/tree.tall-pine.recipe.json` (it needs `assets:import`) is stream
  C2's, which owns the sandbox content.

---

## 15. Errors

Range TAE79xx (ADR 0038). Existing: TAE7901 unknown Generator, TAE7902 invalid Generator or
params, TAE7903 duplicate Generator. New (templates in `procgen_errors.ts`, docs in `docs/errors.md`):

| Code    | Title                       | When                                                                                         |
| ------- | --------------------------- | -------------------------------------------------------------------------------------------- |
| TAE7904 | Invalid Recipe              | Format problems, unknown params, bad ranges, name/file mismatch (all problems listed)        |
| TAE7905 | Unknown Recipe              | Name not in the library (did-you-mean)                                                       |
| TAE7906 | Duplicate Recipe            | Same name from two origins or two Project files                                              |
| TAE7907 | Generator Version mismatch  | Recipe or step written for another Generator Version; fix: review the params, bump the field |
| TAE7908 | Recipe cycle                | `extends` or placement chain loops (the chain is listed)                                     |
| TAE7909 | Critical step on the client | A `critical` step without supplied output                                                    |
| TAE7910 | Invalid mesh data           | `validateMeshData` problems, bad primitive sizes, family mismatch in merge                   |
| TAE7911 | Generation failed           | A worker job failed or the pool is disposed; carries Generator, seed and the cause           |
| TAE7912 | Invalid grammar             | Unknown param in a size, non-positive size, depth or shape limit exceeded                    |
| TAE7913 | Invalid Kit Grid            | Duplicate cell, coordinate out of range, unknown or non-`kitPiece` Kit Set                   |
| TAE7914 | Invalid Bake Metadata       | Missing or malformed `asset.extras.toyart.bake`, or regeneration differs                     |

---

## 16. Tests, exit criteria and CI

| Exit criterion                                                                                                  | Test                                                                                                                                                                                                                                         |
| --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. PROC-03 vectors identical in `deno test` and `dotnet test`                                                   | `packages/procgen/src/seeds/seed_hierarchy_test.ts`, `server/tests/.../Generation/SeedHierarchyTests.cs` over `schemas/fixtures/seed-hierarchy.json`                                                                                         |
| 2. Every built-in Generator byte-identical for the same seed and params; preview contact sheet per preset in CI | `packages/procgen/src/generators_hash_test.ts`: every shipped Generator (defaults and every shipped preset, 3 seeds) run twice inline and once through a 1-worker pool, hashes equal, meshes valid; `tools/procgen/preview_test.ts`; CI step |
| 3. Village Recipe (≥ 10 houses, trees, rocks, scatter) on a 64 m Level; no long task > 50 ms                    | `procgen_village_test.ts` (counts in the output); `apps/sandbox/e2e/procgen.e2e.ts`: `level.procgen-village`, PerformanceObserver `longtask` from Level start to `generation.whenIdle()`, max ≤ 50 ms                                        |
| 4. 10,000 grass instances in ≤ 10 draw calls at 60 fps on desktop `high`                                        | `procgen.e2e.ts`: `level.procgen-grass` at `high`, `renderInfo().drawCalls` with grass minus without ≤ 10 and `generated.visibleInstances` = 10,000; fps: `deno task probe:fps` case `procgen-grass` (real GPU, manual)                      |
| 5. Painting 20 × 20 auto-tiles corners and edges, undoable, saves into the Level                                | `auto_tile_test.ts`; editor `kit_commands_test.ts`; `procgen.e2e.ts` paints with real pointer drags, checks shapes, undo, and the saved document (offline Files Mode or the dump)                                                            |
| 6. `tree.tall-pine.recipe.json` (no code) appears in `deno task catalog`                                        | `tools/catalog_test.ts` (temp Project)                                                                                                                                                                                                       |
| 7. Baked GLB records Recipe, Generator Version, seed and regenerates identically                                | `packages/procgen/src/bake/bake_test.ts`, `tools/procgen/bake_test.ts` (CLI `--verify`, import into a temp Project)                                                                                                                          |

Also: `recipe_format_test.ts` (fixtures for every TAE7904 rule), `resolve_params_test.ts` (extends,
ranges, overrides, TAE7907/7908), `run_recipe_test.ts`, `generation_pool_test.ts` (real workers,
cancellation, groups, transfer, dispose, inline fallback), `poisson_disc_test.ts` (min distance
holds, avoid shapes), `evaluate_grammar_test.ts`, `mesh_ops_test.ts`, primitives tests,
`variation_test.ts`, render `generated_geometry_test.ts`, `instanced_batches_test.ts` (rank/density),
`quality_test.ts` (`decorDensity` values), engine `kit_grid_colliders_test.ts`, editor
`brush_plane_test.ts`. The layering test gains the procgen → assets edge.

CI: the new e2e file is the shard `procgen` (`TOYART_E2E_ONLY=procgen`), added to the `rest` skip
list. `deno task ci` gains `procgen:preview --all`; the `deno` job uploads `procgen-previews`. Every
CI job stays ≤ 10 minutes.

---

## 17. Streams, ADRs, doc updates, terms

### 17.1 Streams

| Stream | Scope                                                                                                                                                                                                                       |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A      | Framework: seeds (TS, C#, vectors), variation, Recipes (format, library, resolve, run), pool, worker and the `generationPool` Resource, errors and their docs, plugin, layering, `recipe` asset type, catalog and schemas   |
| B      | Meshes and Generators: `MeshData` helpers, builder, primitives, ops, hash, kit (generator, auto-tile, sockets), grammar and building, plants, rocks, scatter, `toyPrimitive`, shipped presets, GLB bake writer and metadata |
| C1     | Render: generated geometry, palette colors, material variant, instancing, sway, fade, density, Static Batches, avoid shapes, apply queue, stats, `generatedContent`, Quality `decorDensity`                                 |
| C2     | Engine and apps: options, `game.generation`, automation, Project Recipes, Kit Grid colliders, sandbox Levels and Recipes, `procgen.e2e.ts` (village and grass), probe case                                                  |
| D      | Editor: Kit brush, Recipe drop, overrides editor, bake command, the painting e2e                                                                                                                                            |
| E      | Tools: preview rasterizer and contact sheets, `procgen:bake` CLI, tasks, CI                                                                                                                                                 |

Order: A ∥ B, integrate, then C1 ∥ C2 ∥ D ∥ E, integrate. Shared types (`mesh_data.ts`,
`recipe_document.ts`, `generation_job.ts`, the Components, the error templates) were written before
the streams started. Deviations go to `docs/architecture/m11-notes/<stream>.md` and are folded into
"Implementation notes" here at integration.

### 17.2 ADRs

| ADR  | Title                                                                      |
| ---- | -------------------------------------------------------------------------- |
| 0077 | Recipes and Generator Presets are Data Documents referenced by name        |
| 0078 | Generated meshes carry Palette Slots and render instanced or merged        |
| 0079 | Cosmetic generation runs in a module worker pool with an inline fallback   |
| 0080 | Painted Kit Pieces live in one Kit Grid Component with derived auto-tiling |
| 0081 | Generator previews are drawn by a CPU rasterizer                           |

### 17.3 Doc updates

`packages/procgen/README.md` (new API, Generators, presets, worker), `packages/render/README.md`
(generated content), `docs/editor.md` (Kit brush, Recipes), `docs/art-style/asset-authoring.md`
(Recipe format matches §6.1: `name`, `generatorVersion`, no `style` block; Generator Presets),
`docs/features.md` statuses, `docs/errors.md`, `docs/architecture/overview.md` (procgen → assets solid,
worker pool in §7), `CONTEXT.md`, the milestone page, `AGENTS.md`, `README.md`.

### 17.4 Terms (CONTEXT.md)

- **Generator Preset**: a named, seed-less single-Generator Recipe (`tree.round-oak`); always the
  full term, never "preset" alone.
- **Kit Set**: a `kitPiece` Generator Preset giving a family of Kit Pieces one look and one tiling
  mode (`kit.hedge`).
- **Kit Grid**: the `kitGrid` Component: the painted cells of one Kit Set on one plane.
- **Auto-tiling**: choosing each Kit Piece's shape from its neighbours; derived, never stored.
- **Generation Pool**: the Web Workers that run Cosmetic Generators.
- **Static Batch**: single generated meshes of one Chunk and Material Family merged into one draw.
- **Bake Metadata**: the Recipe, Generator Version, seed and mesh hash stored in a baked GLB.

---

## 18. Deferred

- C# Recipe reading and running Critical steps (M12); Level `settings.recipe` stays reserved.
- Edit Layer Kit Piece ops (M13); Chunk streaming of generated content (M13).
- CPU baking of PROC-12 detail to textures; image Generators and PNG/KTX2 bakes (no shipped image
  Generator yet; the GLB writer is the only bake target in M11).
- LODs for generated meshes (M18), `BatchedMesh` (instancing plus static batches cover M11).
- Grammar operators beyond the four (comp, roof hips as operators): later, only with a use case.
