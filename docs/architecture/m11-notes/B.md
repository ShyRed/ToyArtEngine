# M11 stream B: Meshes and Generators — implementation notes

Deviations from `docs/architecture/m11-runtime-api.md` and decisions the contract left open.

## Branch base

- This worktree branch was created from `main`, not from `feat/m11-procedural-building-blocks`.
  Fast-forwarding the branch was not permitted, so the contract, ADRs 0077–0081 and the shared
  procgen files were copied unchanged from `feat/m11-procedural-building-blocks`
  (`git checkout feat/m11-procedural-building-blocks -- docs packages/procgen`). They are
  byte-identical to that branch, so the integration merge sees no conflict in them.
- Stream A's stubs (`static_merge.ts`, `mesh_generators.ts`, `shipped_presets.ts`) were not on
  that branch yet; this stream writes the full files. The integrator keeps stream B's versions.

## Meshes (§3)

- `MeshTransform` lives in `src/mesh/affine.ts` and is re-exported from `mesh_builder.ts` (the
  contract's location). `rotationY` is applied after `rotation` when both are given.
- `MeshBuilder.append` accepts a part of any family; the builder's family wins (merging checks
  families in `mergeMeshes`, which throws TAE7910).
- `MeshBuilder.build()` of a builder that never named a slot gets `["cream"]`, so every built
  part has 1..255 slots.
- Added helpers beyond the contract: `generatedMesh(parts, sockets)` (groupByFamily + bounds) in
  `mesh_ops.ts`, `applyToyShading` (gradient then AO) and the default constants in `shading.ts`,
  `hashBytes` in `mesh_hash.ts`, `MAX_MESH_SLOTS` and `MAX_MESH_PARTS` in `mesh_data.ts`.
- `validateMeshData` also refuses an empty slot table and an empty family; `validateGeneratedMesh`
  also checks socket normals and finite bounds.
- Hash folding (§3.4 leaves it open): the canonical bytes are cut into 4 KiB blocks; two lanes
  start at seeds 0 and 0x9747b28c; for each block `a = murmur3(block, a)` then
  `b = murmur3(block, b ^ a)`; the hash is `hex8(a) + hex8(b)`. Sockets (name, position, normal)
  are part of the canonical bytes; bounds are not (they derive from the parts).
- `applyVertexAo`: occlusion = clamp(0.7 × ground + 0.3 × facing down), ground = 1 − y/aoHeight;
  `aoHeight` defaults to 0.3 m. Shade is clamped to 0.5..1.5 by both helpers.
- `unionConvex` derives each part's hull from its own triangle planes and treats a part as convex
  when every vertex lies behind every plane (1e-4 m); no separate hull computation.

## Primitives (§3.3)

- `blob` `detail` 1, 2, 3 = 80, 320, 1 280 triangles (icosphere subdivided `detail` times).
- `pill.length` is the total height (caps included; shorter than 2 × radius gives a sphere).
- `roundedBox` needs `segments` ≥ 2 (a 1-segment bevel would be a chamfer the face-grid method
  cannot express); 2 → 108 triangles, 3 → 300.
- `extrusion` accepts either winding; outline turns sharper than 50° keep a hard vertical edge
  (`PRIMITIVE_DEFAULTS.creaseDegrees`). `lathe` uses the same crease rule along its profile.
- Bevel defaults use the smallest bounding-box dimension and the principles.md table; the
  kit-piece row (8 %) is not chosen automatically: Kit Sets pass `bevel` explicitly.

## Kit Pieces (§9)

- `kitPiece@1` params live in `src/kit/kit_piece_params.ts` (`KIT_PIECE_PARAMS`, `KIT_OPENINGS`,
  `KitPieceParams`); the generator file only wires them.
- Pieces are one part in the Kit Set's family (trim uses `trimSlot` in the same family).
- `variant` 0 is the plain shape; 1..3 jitter path stones, fence pickets and posts and isolated
  wall pillars (seed `deriveSeed(seed, "variant", variant)`). Floors, walls with neighbours,
  ramps, stairs and roofs do not vary, so tiled neighbours always meet.
- A `ramp` is a bevelled wedge of ~40 triangles, below the Kit block budget's 200 lower bound;
  every piece stays at or under 1 200. Straight walls use 2 bevel segments (108 triangles) so a
  three-floor tower stays under the building budget.
- Roof pieces rise from the south edge towards north with pitch atan(height / cellSize) and are
  shortened so the tilted slab stays inside the cell; their top is therefore slightly above
  `height` minus nothing and below `height` + thickness.
- `corner` uses the given sides mask when it is two adjacent arms, else north + east.
- Walls with an `opening` are always straight east-west walls (ends flush); doors have a trim
  panel and lintel trim, windows a lintel and sill trim (no side frames: triangle budget).
- Added `src/kit/kit_cells.ts`: `compareKitCells`, `sortKitCells`, `validateKitCells` (TAE7913 for
  duplicates, range, order and the 65 536 cell cap). `autoTile`'s xy plane compares neighbours at
  the same `z` (always 0 in practice). `tileShape` treats `none` like `line`.

## Grammar and buildings (§10)

- `GrammarSize` in a preset is a string ("1.2", "floorHeight", "1r"): core's field schema has no
  number-or-string field, so `rules` (a list of variants tagged `op`) declares sizes as strings.
  The TS type and `evaluateGrammar` still accept numbers.
- A split gap is a part whose `then` is absent, null or "" (the params schema declares `then` as
  an optional string, so presets omit it rather than write null).
- `attach` with `then` continues on the **same** scope for every `at` (the contract says "the
  attached piece's scope"). This lets one scope chain several attaches (roof, then chimney, then
  storeys). Chimney placement uses the roof the building placed, not the scope.
- Sizes may name: width, depth, floors, floorHeight, roofPitch, windowChance, `totalHeight`
  (floors × floorHeight), `cellSize` and `thickness` (the Kit Set's).
- Rule choice for several rules uses `new SeededRandom(deriveSeed(seed, "object", shape.id))`,
  which equals `objectSeed(seed, shape.id)` of stream A (written locally to avoid a dependency
  on a file of another stream). Shape ids are creation order, the Lot is 0.
- Attachment semantics in the building: `wall` at a face puts one wall per cell along it, each a
  window with chance `windowChance`; `door` puts a door into the middle cell of its face (and is
  grouped with that scope's walls); `window` makes every cell of its face a window; `floor` and
  `path` put one slab (≤ 0.15 m) under the whole scope; `fence` runs along its faces at 0.6 m (or
  the Kit Set's height for a fence Kit Set); `roof` places the building's `roof` kind; other
  pieces (ramp, stair, corner) fill the scope footprint.
- Without `input.recipes.kit` (a direct `generators.run`, the hash test) the building looks the
  Kit Set up in `SHIPPED_RECIPES` (extends merged), else uses the kitPiece defaults. Ranges in a
  Kit Set's params take their minimum in that fallback.
- Only the first door socket is returned.

## Plants, rocks, scatter, toyPrimitive (§8)

- `plant`: tufts take `canopyCount ± 1` blades clamped to 3–7; every third blade uses
  `accentSlot`. Flowers use `trunkSlot` for the center, `canopySlot` for stem and leaves,
  `accentSlot` for petals (5–8 by `canopyCount + 3`). Tree canopies alternate `canopySlot` and
  `accentSlot` for a two-tone look. Bush sway is 0.2..0.6.
- `rock`: chunkiness picks the icosphere detail (> 0.66 → 1, > 0.33 → 2, else 3; one less above
  4 rocks) and strengthens the displacement by up to 60 %; no extra quantization step. Rocks sink
  6 % of their height into the ground, so `bounds.min.y` is slightly negative.
- `decorScatter`: margin applies on every side (area = size − 2 × margin). Clumping keeps a point
  when noise01 > clumping + (u − 0.5) × 0.2 with `u` the point's second random number. A point's
  random stream is `SeededRandom(deriveSeed(seed, "object", i))` (= `objectSeed(seed, i)`), its
  first float the rank. Poisson sampling stops at 200 000 points (`POISSON_HARD_LIMIT`).
- `toyPrimitive` `lathe` is a fixed spinning-top profile scaled to `size`; `noise` applies to
  `blob` only.

## Generator Presets

- 22 presets (the §8 table). Every Palette Slot they name exists in **both** shipped Style
  Presets (the test enforces it); so `tree.*` use `felt-grass`/`mint` instead of the Generator
  defaults `canopy`/`canopy-light` (diorama only), and roofs use `tomato` and `sky-blue` instead of
  `clay-red`. `bridge.plank` is 1.6 × 4 m (the contract gives no size).
- Budgets enforced by `generators_hash_test.ts` (asset-authoring.md, high quality): trees
  900–5 000 (a cone fir is three smooth cones, ~1 080, below the 1 500 guideline on purpose),
  bushes 300–3 000, flowers 100–1 500, grass tufts 8–100 (instanced by the ten thousand), rocks
  80–3 000, Kit pieces 12–1 200 for every piece kind and sides 0/5/7/15, buildings and the bridge
  3 000–10 000.
- `packages/procgen/presets/*.recipe.json` must be excluded from `deno fmt` (contract §6.1,
  stream A's `deno.json` change); this stream did not edit `deno.json`.

## Generators hash test

- `generators_hash_test.ts` runs every Generator inline twice; the 1-worker pool half of exit
  criterion 2 needs stream A's pool and is left to integration.

## Bake (§14.2)

- `readBakeMetadata(glb, file = "GLB")` takes an optional file name for the TAE7914 message.
- The metadata object is written with sorted keys. Each primitive's material is named
  `<family>_<slot>`, matching the importer's name-prefix fallback.
- `verifyBake` builds the input of a Generator with `recipeParams` from `metadata.recipes`
  (extends merged root first, ranges sampled with `SeededRandom(deriveSeed(seed, "param",
  field))`, integers by the Generator's field kind). If stream A's resolver seeds nested Recipes
  differently, ranges in a Kit Set would not regenerate; shipped Kit Sets have no ranges. A
  Generator Version mismatch or a missing closure Recipe throws TAE7914. Added
  `regenerate(metadata, generators)`.
