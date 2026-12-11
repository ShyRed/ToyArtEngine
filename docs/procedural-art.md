# Procedural art

How a Game gets finished-looking toy scenes without shipping textures or character models: light
from the sky and a Lighting Mood, surfaces with baked detail, dense grass, distant foliage as
Impostors, nature from Recipes and characters from the Toy Figure Generator. Everything on this
page is **generated at load, cosmetic, and varies by uniforms**: it never feeds physics, gameplay or
the server, and changing a Mood, a bake strength or a grass density never builds a shader.

The binding contract is [m21-runtime-api.md](architecture/m21-runtime-api.md); the decisions are
ADRs [0124](adr/0124-environment-light-from-the-resolved-style.md) to
[0129](adr/0129-ultra-quality-and-smaa-without-taa.md). Terms are defined in
[CONTEXT.md](../CONTEXT.md). Art numbers live in [art-style/](art-style/README.md), and the four
scenes that define "finished" are in [look-targets.md](art-style/look-targets.md). Budgets are in
[performance.md](performance.md#look-targets-m21).

| Section                                                             | What it covers                                                   |
| ------------------------------------------------------------------- | ---------------------------------------------------------------- |
| [Quality and what scales](#quality-and-what-scales)                 | The opt-in `ultra` Quality and what each Quality changes         |
| [Lighting Moods](#lighting-moods)                                   | Named light sets in a Style Preset; picking and blending them    |
| [Environment light](#environment-light)                             | The sky's environment map and light probe                        |
| [Haze and Light Shafts](#haze-and-light-shafts)                     | Haze in the sky, god rays, Shaft Cards and motes                 |
| [Shadows](#shadows)                                                 | Cascades, PCSS, shaped blob shadows and contact AO               |
| [Texture Bakes](#texture-bakes)                                     | Bake Recipes, the family defaults and a part's own bake          |
| [Mesh Detail](#mesh-detail)                                         | Vertex AO, curvature and edge wear on generated meshes           |
| [The Generation Cache](#the-generation-cache)                       | What is cached in IndexedDB and how to bypass it                 |
| [Grass Fields](#grass-fields)                                       | `grassField`, painting density, Grass Benders, Open Worlds       |
| [Impostors](#impostors)                                             | Distant foliage and rocks as dithered atlas cards                |
| [Nature Recipes](#nature-recipes)                                   | The M21 nature Generators and 18 shipped Recipes                 |
| [Toy Figures](#toy-figures)                                         | `toyFigure`, archetypes, parts, the shared clips and Face Decals |
| [Pipeline Warm-up and load time](#pipeline-warm-up-and-load-time)   | What happens behind the loading Screen; the load report          |
| [Render Time and frozen captures](#render-time-and-frozen-captures) | `renderer.time`, `?frozen=`, deterministic captures              |
| [Look Targets and the Art Review](#look-targets-and-the-art-review) | The four Look Target Levels and `deno task art:sheet`            |
| [WebGL2](#webgl2)                                                   | Backend coverage and gaps                                        |
| [Errors](#errors)                                                   | The TAE codes of this page                                       |

## Quality and what scales

A fourth Quality Preset, `ultra`, sits above `high` for strong graphics cards
([ADR 0129](adr/0129-ultra-quality-and-smaa-without-taa.md)). The engine never picks it on its own:
the start pick and Adaptive Quality's step up stop at `high` (`AUTO_QUALITY_LEVELS`). A Player picks
it in the settings Screen (the last row, hint "For strong graphics cards."), and a Game can choose it
with `createGame({ quality: "ultra" })`, `game.renderer.setQuality("ultra")`, `?quality=ultra` or
the dev console's `quality ultra`. Adaptive Quality steps down from it to `high` like from any level.
Settings stay format v4: `graphics.quality` only gained a value.

Quality changes cost, never the identity of a scene (M21 invariant I1): a Look Target keeps its
palette, silhouettes, Mood, baked detail and composition at `low`. The M21 rows of
`qualitySettings(level)`:

| What                                       | low             | medium          | high            | ultra              |
| ------------------------------------------ | --------------- | --------------- | --------------- | ------------------ |
| Anti-aliasing                              | FXAA            | MSAA 4× (SMAA¹) | MSAA 4× (SMAA¹) | MSAA 4× (SMAA¹)    |
| Environment map (sky cube face)            | 64 px, single   | 128 px          | 256 px          | 256 px             |
| Light shafts                               | Shaft Cards     | Shaft Cards     | god rays, ½ res | god rays, full res |
| Shadow cascades (third person, Open World) | none (blobs)    | 2 × 1024        | 2 × 2048        | 2 × 2048, PCSS     |
| Screen-space contact shadows               | —               | —               | —               | on                 |
| AO resolution                              | off             | ½               | ½               | full               |
| Texture Bake size / GPU cap per Level      | 256 px / 16 MiB | 512 px / 32 MiB | 512 px / 48 MiB | 1024 px / 96 MiB   |
| Grass blades (budget / blade range)        | 20 000 / 18 m   | 60 000 / 28 m   | 150 000 / 40 m  | 300 000 / 55 m     |
| Impostors beyond / view cell               | 20 m / 64 px    | 28 m / 96 px    | 35 m / 128 px   | 50 m / 192 px      |
| Toy Figure detail / triangles              | 0 / 1 500       | 1 / 2 500       | 2 / 4 000       | 3 / 6 000          |
| Pipeline budget after warm-up              | 64              | 96              | 128             | 160                |
| Decor draw distance, Animation LOD         | × 0.6, × 0.5    | × 0.8, × 0.75   | × 1, × 1        | × 1.25, × 1.25     |

¹ SMAA wherever the scene pass cannot multisample, such as `medium` on WebGL2;
`game.renderer.effects.antialias` reports the method in use. No temporal anti-aliasing ships: it
ghosts on hull outlines and reprojects skinned, morphed and transparent content wrongly. The full
table, including the pre-M21 rows, is in
[style-system.md](art-style/style-system.md#quality-presets).

## Lighting Moods

A **Lighting Mood** is a named, static light set inside a Style Preset (Style Preset v3, STY-14,
[ADR 0125](adr/0125-lighting-moods-expand-before-blending.md)). It may
override only the light-related sections (`MOOD_SECTIONS`): `lighting`, `sky`, `fog`, `shafts`,
`post.grade`, `post.bloom` and the palette keys `sky`, `horizon`, `bounce`, `shadowTint` and
`aoTint`. A Mood never touches the camera, materials, outlines, shading, animation, UI or audio.

| Preset      | Moods (default first)                              | Tables                                                           |
| ----------- | -------------------------------------------------- | ---------------------------------------------------------------- |
| `diorama`   | `warm-afternoon`, `misty-morning`, `bright-noon`   | [diorama.md](art-style/diorama.md#lighting-moods-m21-sty-14)     |
| `storybook` | `soft-daylight`, `golden-backlight`, `bright-noon` | [storybook.md](art-style/storybook.md#lighting-moods-m21-sty-14) |

A shipped preset's own values **are** its default Mood, so that Mood overrides nothing. Pick a Mood
in any place that takes a style override:

```ts
// A Level's style: a Preset Blend whose override names the Mood.
// "style": { "blend": { "storybook": 1 }, "overrides": { "mood": "golden-backlight" } }

// At runtime, faded in over 2 s like any Style Layer.
const noon = game.style.push({ mood: "bright-noon" }, { blendIn: { durationS: 2 } });

// A Style Zone that turns the light misty while the Player Character walks in.
game.style.registry.registerLayer("glade-mist", { mood: "misty-morning" });
game.world.spawn({
  transform: { position: { x: 20, y: 0, z: 0 } },
  styleZone: { shape: "box", size: { x: 16, y: 10, z: 16 }, falloff: 8, style: "glade-mist" },
});
```

- **Moods blend value by value.** Each contributor's Mood is expanded into concrete values before
  the blend (`expandMood`): colours mix in OKLab, angles along the shortest path, numbers linearly.
  A Style Zone between `misty-morning` and `warm-afternoon` at 50 % is the OKLab midpoint of the
  two Moods' values, never a snap.
- **An override's Mood comes from the base presets.** An override that sets `mood` takes the Mood's
  values from the heaviest preset of the base that defines that id, and its own fields win over the
  Mood's (`{ mood: "misty-morning", fog: { far: 60 } }`).
- **The Mood name is a label.** `game.style.preset.mood` names the heaviest contributor's Mood (a
  layer only at weight 0.5 or more). It never selects values; the blended values do.
- **Unknown Moods.** An override naming a Mood that no contributing preset defines fails with
  [TAE4016](errors.md#tae4016) from `game.style.push`, `registry.registerLayer` and a Level load; a
  Style Zone whose layer names one is skipped and warned once. A Mood that touches another section,
  or a `mood` that names no key of `moods`, fails validation with [TAE4015](errors.md#tae4015).
- **Custom presets.** Add your own Moods under `moods` of a `*.style.json`. `completeStylePreset`
  keeps a partial preset's own `moods` (and then needs a `mood` among them); without `moods` it
  takes Diorama's. Style Presets of version 2 migrate to 3 with one empty `default` Mood, no
  environment light, no haze in the sky and no shafts, so they look exactly as before.

There is no animated day cycle (STY-12 stays a Could); to change the time of day, fade from one
Mood to another.

## Environment light

Every Material Family gets its ambient light and its glossy reflection from the sky (REN-33,
[ADR 0124](adr/0124-environment-light-from-the-resolved-style.md)):

- **Environment map.** The resolved sky, sun disc and haze are rendered into a cube map
  (`environmentMapSize` per face; clouds where `environmentReflections` is `full`) and prefiltered
  (PMREM) into one persistent target. It regenerates at start, after a Quality switch, on
  `renderer.environment.invalidate()` and when the resolved light moved by more than
  `ENVIRONMENT_CHANGE_DELTA_E` (0.02 OKLab ΔE, or 2° of sun angle), at most once every
  `ENVIRONMENT_MIN_INTERVAL_S` (0.5 s), never inside a Frame's main render.
- **Light probe.** Nine spherical-harmonics coefficients of the resolved sky, sun and ground are
  computed on the CPU every Frame (`renderer.environment.probe`, 27 floats). Because they come from
  the resolved style, a Style Zone's probe weight is its blend weight: one probe per Style Zone
  without per-object probes.
- **Style.** `lighting.environment.intensity` (0–2) mixes the toy material's hemisphere light
  toward the probe (0 = the M03 look, 1 = probe only); `lighting.environment.reflection` (0–2)
  weights the glossy reflection, × each family's `specularWeight`. The shipped default Moods use
  0.8 / 0.6 (Diorama) and 0.7 / 0.5 (Storybook).
- **Quality.** `low` reads the 64 px map at one fixed roughness (`single`); `medium` and up sample
  the full mip chain. Paper Cutouts and particles take only the probe; water tints its colour by the
  probe's hue.

`game.renderer.environment.weight` (default 1) multiplies both terms; 0 turns the environment light
off without a rebuild. The Negative Control `negctl-environment-off` gets the same image through its
style instead (`lighting.environment { intensity: 0, reflection: 0 }`), because a Visual Baseline
case sets a style, not a renderer member.
`renderer.environment.stats` counts regenerations. A failed regeneration keeps the probe only and
warns once ([TAE2021](errors.md#tae2021)).

## Haze and Light Shafts

- **Haze in the sky.** `fog.skyAmount` (0–1) mixes the fog colour into the sky toward the horizon,
  so distant layers and the sky meet in one haze. Distance and height fog are unchanged.
- **Shaft style.** `shafts` in a Style Preset or Mood: `strength` (0–2, 0 = no shafts), `color`
  (default `#FFF2D0`), `decay` (0.90–0.99) and `length` (0.1–1) of the god rays, and `motes` (0–1).
- **God rays** (`high`, `ultra`): a post stage blurs a sky and sun mask radially toward the sun's
  screen position in 32 samples (half resolution on `high`, full on `ultra`) and adds it, fading
  out when the sun is behind the camera or far off screen.
- **Shaft Cards** (`low`, `medium`): additive cards a Level or Recipe places where light falls
  through an opening or a canopy. The transform is the lit spot on the ground; the card extends
  `size.y` toward the light (`alignToLight`, default) or along the transform's +Y, and turns around
  that axis to face the camera. All cards are one instanced draw; at `high` and above (and at
  strength 0) they draw nothing.

```json
{
  "id": "canopy-shaft",
  "transform": { "position": { "x": 4, "y": 0, "z": -2 } },
  "shaftCard": { "size": { "x": 2, "y": 8 }, "strength": 1, "alignToLight": true, "seed": 7 }
}
```

- **Motes** drift inside each card (about 24 × `motes` × strengths per card) or, with god rays, in
  front of the camera along the shaft direction. Reduced motion stills them (they stay visible).

## Shadows

- **Cascades.** On `medium` and above the follow, orbit and free rigs and every Open World camera
  get two shadow cascades; the three-quarter and side-scroller rigs keep one fitted map. The mode
  changes only on a Quality switch or a Level load whose rig class differs, inside the warm-up.
- **PCSS** at `ultra`: contact-hardening soft shadows whose light size follows
  `lighting.shadows.softnessTexels`. Other Qualities filter with PCF.
- **Shaped blob shadows and contact AO** (every Quality, one instanced draw): the optional
  `contactShadow` Component sets `shape` (`auto`, `disc`, `capsule`, `oval`; `auto` is an oval when
  the footprint is longer than 1.3 × its width), a footprint `scale`, and for static props `ao` with
  `aoStrength` (a soft dark patch at the base, × `lighting.shadows.aoStrength`). Blobs squash with
  the body and fade with height; Entities with a dynamic body never draw the AO patch. Without the
  Component an Entity keeps its M03 disc.
- **Screen-space contact shadows** at `ultra` only: a short ray march toward the key light darkens
  thin contacts that the shadow map misses.

## Texture Bakes

A **Texture Bake** is a tileable RGBA8 detail texture rendered on the GPU at load by one of eight
fixed **Bake Recipes** (PROC-33, [ADR 0126](adr/0126-texture-bakes-and-the-generation-cache.md)):
R is albedo variation, G/B the height gradient and A a cavity mask. It is the _pattern_ scale of
surface detail; the M03 Detail Recipes stay as the micro scale.

| Bake Recipe      | Pattern                                   | Params (range, default)                      | Tile |
| ---------------- | ----------------------------------------- | -------------------------------------------- | ---- |
| `stitching`      | Quilted seams with puffed cells           | `cellM` 0.02–1 (0.12), `puff` 0–1 (0.5)      | 1 m  |
| `grain`          | Wood grain rings and pores                | `rings` 0–1 (0.5), `pores` 0–1 (0.3)         | 1 m  |
| `ripples`        | Long soft wind ripples (sand)             | `waveM` 0.05–4 (0.6), `sharpness` 0–1 (0.4)  | 4 m  |
| `layerLines`     | Sandstone strata with soft breaks         | `bandM` 0.01–2 (0.15), `breaks` 0–1 (0.3)    | 2 m  |
| `glaze`          | Glaze pooling and fine crazing            | `pooling` 0–1 (0.6), `crazing` 0–1 (0.2)     | 1 m  |
| `paintedStrokes` | Painted grass and leaf strokes            | `strokeM` 0.01–1 (0.08), `density` 0–1 (0.6) | 2 m  |
| `speckle`        | Vinyl and plastic speckle with soft dents | `density` 0–1 (0.3), `dents` 0–1 (0.2)       | 1 m  |
| `lumps`          | Rounded stone lumps with cavities         | `sizeM` 0.05–2 (0.3), `cavities` 0–1 (0.4)   | 2 m  |

**Family defaults.** Each Material Family names its bake in the Style Preset:
`materials[family].bake = { recipe, strength, normalStrength, tileM }`. The shipped presets use
`lumps` for clay, `grain` for wood, `stitching` for fabric, `paintedStrokes` for felt, `glaze` for
ceramic, `speckle` for vinyl, glossy plastic and painted metal, and `none` for the rest. `strength`
and `normalStrength` blend like any style number, `tileM` sets the sampling scale (a style tweak
never re-bakes), and the recipe itself is discrete (a blend never mixes two recipes).
`materials[family].wear` (0–1) sets how much the [Mesh Detail](#mesh-detail) edge wear lightens and
dulls convex edges.

**A part's own bake.** A Generator can give a mesh part its own recipe, seed and params; strengths
still come from the style:

```ts
const cap = new MeshBuilder("vinyl");
cap.bake = { recipe: "speckle", seed: context.seed, params: { density: 0.5 } };
```

`validateBakeSpec` checks a spec (unknown recipe, unknown param or a value out of range:
[TAE7963](errors.md#tae7963)). Bakes are sampled triplanar over the object-space position in
metres, so generated meshes need no UV unwrap. Identical specs share one texture.

**Budget.** Bakes are `textureBakeSize` px (256 / 512 / 512 / 1024). When a Level's bakes pass
`textureBakeGpuBytes`, the largest are halved until they fit and [TAE2024](errors.md#tae2024)
names the Level; no bake is ever dropped. A bake that fails to render leaves the part on the neutral
bake ([TAE2022](errors.md#tae2022)). `game.renderer.bakes.stats` reports resident textures, GPU
bytes, renders, cache hits and misses and the time spent. Bakes stay off the first-playable path:
the Level warm-up uploads cache hits (`bakes.whenCached()`), and a cache miss keeps the neutral
bake until it renders in play, then swaps in. Since M23 Texture Bakes and Impostor bakes share one
per-Frame bake budget (`FrameBakeBudget`, 3 ms of submit per worked Frame): a bake starts only
while the Frame's spent time is under it, and a Frame that went over earns rest Frames, whoever
submitted the bake. `bakes.whenIdle()` resolves when every requested bake is resident and renders the
remaining ones at once; deterministic captures and `__toyart.generation.whenIdle()` wait for it.

Bakes may differ slightly between GPU vendors (they are cosmetic); the backend kind is part of the
cache key, and visual baselines are captured on the pinned CI backend only. Game-defined Bake
Recipes are deferred: Games pick and parameterize the eight engine recipes.

## Mesh Detail

Every shipped mesh Generator ends with `finishMesh(parts, sockets?, detail?)`
(`@toyart/procgen/generators`), which computes **Mesh Detail** for all parts at once (PROC-34):
four floats per vertex in `MeshData.detail`, `[ao, curvature, wear, 0]`.

- **AO** (1 = open): a hemisphere ray march through a voxel distance field of the whole mesh plus
  a ground plane, so a mushroom cap shades its stem and a ledge lip shades the wall below.
- **Curvature** (−1 to 1, convex > 0) from neighbouring normals, used for a soft dry-brushed edge
  highlight (`shading.edgeHighlight`).
- **Wear** (0–1): convexity × seeded noise, a lighter, less glossy band on edges
  (`materials[family].wear`).

A Game's own mesh Generator gets the same by ending with `finishMesh(parts, sockets, { seed })`, or
by calling `computeMeshDetail(mesh, options)` on a `GeneratedMesh`. Options (`rays` 12, `grid` 32,
`reach` 0.35, `wearThreshold`, `seed`) are TUNED defaults. Since M23 (PERF-22) the AO rays follow a
two-dimensional Sobol sequence over the whole hemisphere (12 rays, mean AO error 0.0197 against a
256-ray reference, held at ≤ 0.023 by `mesh_detail_test.ts`), and 6,000 vertices take about 3.4 ms
(`bench:check` enforces 4 ms). The Mesh Detail version is part of every Generation Cache key
(`meshDetail@2`), so detail cached before M23 misses once. Since M21 `shade` holds only the vertical
gradient; the M11 vertex AO (`applyVertexAo`) is gone. Mesh Generators `toyPrimitive`, `kitPiece`,
`building`, `plant` and `rock` are version 2 for this; Recipes that pinned version 1 were moved to 2.

Where Mesh Detail is not drawn: instanced decor draws (a mesh with two or more instances) leave
the attribute out to stay within three.js's vertex buffer limit; `terrainDressing@1` keeps neutral
detail (per-Chunk AO would seam at Chunk borders); imported glTF models, primitives and Paper
Cutouts carry none.

## The Generation Cache

Texture Bakes, Toy Figure meshes, Face Decal atlases and Impostor atlases are cached best effort in the IndexedDB
database `toyart-generation` (one store per namespace `bake`, `impostor`, `figure`; ADR 0126).
Keys hash the recipe or Generator id and version, the params, seed, size and backend kind, so a
change of any of them misses. The cache holds at most `GENERATION_CACHE_MAX_BYTES` (96 MiB) and
evicts the least recently used entries.

- It is an accelerator only: a quota error, a blocked open, private browsing or a corrupt entry
  turns it into a no-op for the session (`stats.failures`), and the load generates as usual.
  Nothing critical is ever stored.
- One session cache per Game serves all of them. `game.generation.cache = false` turns it off for
  the rest of the session (no lookup, no store), and `?nocache=1` starts the session with it off
  (cold load measurements). Keys carry the engine's major.minor version.
- Code that needs its own cache calls `openGenerationCache({ maxBytes })`; tests use
  `createNoopGenerationCache()` or the in-memory store.
- An Impostor species asks the cache first; after a miss its GPU bake is read back and stored, so
  the next load uploads the atlas instead of baking it.

## Grass Fields

A **Grass Field** is a `grassField` Entity: a rectangle of GPU-built grass blades whose density is
painted per cell (REN-38, [ADR 0127](adr/0127-grass-field-and-impostors.md)).

```json
{
  "id": "meadow-grass",
  "transform": { "position": { "x": 0, "y": 0, "z": 0 } },
  "grassField": {
    "size": { "x": 24, "y": 16 },
    "density": { "cellM": 0.5, "data": "" },
    "bladesPerM2": 400,
    "height": 0.18,
    "colorSlot": "felt-grass",
    "wind": 1,
    "seed": 3
  }
}
```

| Field         | Default      | Meaning                                                                   |
| ------------- | ------------ | ------------------------------------------------------------------------- |
| `size`        | 16 × 16 m    | Field size on x and z, centred on the transform (its rotation is ignored) |
| `density`     | 0.5 m, `""`  | `cellM` cells, row-major bytes (0 none, 255 full) as base64; `""` = full  |
| `bladesPerM2` | 400          | Blades per m² at full density on `high`, scaled by the Quality's budget   |
| `height`      | 0.18 m       | Blade height                                                              |
| `colorSlot`   | `felt-grass` | Palette Slot of the ground below; tips lighter, roots toward `aoTint`     |
| `wind`        | 1            | × the generated wind (0–2)                                                |
| `seed`        | 1            | Blade placement and colour noise                                          |

- **Drawing.** Blades are built in the vertex stage from the instance index per 8 m tile
  (`GRASS_TILE_M`); tiles inside `grassBladeRangeM` × the draw distance scale get blades, nearest
  first, until the Quality's `grassBlades` budget is spent; tiles out to twice that range get grass
  cards with a dithered fade. Blades follow the ground below the field (sampled once at load) and
  sway with the render clock. `game.renderer.grass.stats` reports blades, cards, tiles and benders
  of the last Frame.
- **Painting.** In the editor (F1) the Kit brush and the Terrain brush have a **Grass** mode: paint
  or erase (or hold Alt), radius 0.25–16 m, strength 0.05–1. A stroke is one undo step and is saved
  with the Level. Without a field under the brush, the first stroke asks to create one
  (`editor.grass.createField`) covering the brush area. Code can paint with the pure helpers
  `decodeGrassDensity`, `paintDensity`, `encodeGrassDensity` and `densityCoverage` (exported by
  `@toyart/procgen` and `@toyart/engine`).
- **Bending.** A `grassBender { radius, strength }` bends blades away from an Entity: the 16
  nearest benders (`GRASS_MAX_BENDERS`) go to the GPU each Frame, and a tip moves by
  `strength × (1 − d / radius)²`, at most 70 % of the blade height (`grassBendOffset` is the pure
  reference). Every Character with a Character Controller gets a default bender (radius 0.5 m); it
  is left out of Level saves while it keeps its defaults, so authored Levels stay unchanged. Add one
  to a rolling ball or a cart yourself.
- **Open Worlds** grow grass on their own: every Chunk in the render ring gets a field over its
  terrain whose density is the terrain's `grass` material weight. Paint grass there with the
  Terrain brush's `paint` mode and material `grass`; the field follows when the Chunk's Critical
  Data changes.
- **Errors.** A density grid whose length does not match `size` and `cellM` logs
  [TAE2025](errors.md#tae2025) and the field draws nothing until it is valid.

Grass is never a budget lever for identity: `low` keeps the field (fewer blades, shorter range), it
only thins.

## Impostors

An **Impostor** replaces a distant generated tree, bush or rock with a card that shows a baked
image of it (REN-39, [ADR 0127](adr/0127-grass-field-and-impostors.md)). Mark a Recipe as an
Impostor **species** with a top-level `"impostor": true` (an optional field; Recipe format stays
1). A species is one Recipe name plus variant seed.

```json
{
  "type": "recipe",
  "formatVersion": 1,
  "id": "recipe.tree-tall-oak",
  "doc": "A taller layered oak, drawn as an Impostor far away.",
  "extends": "tree.layered-oak",
  "generator": "plant",
  "generatorVersion": 2,
  "impostor": true,
  "name": "tree.tall-oak",
  "params": { "height": [4, 5] },
  "seed": null,
  "steps": [],
  "tags": ["tree"]
}
```

- **Baking.** After a species' meshes first draw, the renderer bakes them through the toy material
  (current Mood, no outline) from 8 × 8 hemi-octahedral directions into an atlas of
  `impostorViewSize` px cells, or uploads the atlas from the Generation Cache. The Level warm-up
  only looks atlases up in the cache (M23); a miss bakes after the first playable Frame in slices
  of 8 views per Frame under the shared per-Frame bake budget (see Texture Bakes), and until its
  atlas is complete the species draws its meshes at every distance, so nothing disappears.
  Atlases re-bake when the Mood's key light turns by more than 15°, because the shading is baked
  in; a re-bake keeps showing the old atlas until the new one is complete.
- **Owner Batches.** An Entity with an Impostor Recipe (an Impostor owner) never joins its Chunk's
  Static Batch. Since M23 (PERF-15, [ADR 0142](adr/0142-impostor-owner-batches.md)) the near
  owners of one species share an **Owner Batch**: one instanced draw per species, mesh part and
  64 m cell. Each instance carries its owner's fade and a hidden flag in the `ownerState` instance
  attribute, so fading or hiding an owner changes an attribute, never a draw or a pipeline, and a
  batch whose owners are all behind their cards or hidden is not drawn. The renderer finds an
  owner's instances through the Owner Index by its `EntityId`, so Chunk content and spawned
  Entities (which have no Stable ID) work alike.
- **Switching.** An Entity with an Impostor Recipe beyond `impostorDistanceM` × the draw distance
  scale moves from its meshes to its species' card batch (one instanced draw per species; cards
  are never frustum-culled, so they are not split into cells). Over the last `IMPOSTOR_FADE_M`
  (4 m) the card dithers in with a screen-door pattern while the mesh dithers out with the
  complementary pattern, then the mesh hides. No transparency, no sorting, no pop.
- **Impostor Variants.** Every placement with its own seed would be its own species, with its own
  atlas and card batch. So the placements of an Impostor Recipe whose seed the engine derives
  (Critical placements) use one of a few **Impostor Variants**: `impostorVariantSeed(recipe,
  seed, variants)` maps the seed onto one of the Recipe's `impostorVariants` fixed seeds (an
  optional Recipe field, an integer 1–16, default `IMPOSTOR_VARIANTS_DEFAULT` 6; outside that
  range, or without `"impostor": true`, it fails with [TAE7966](errors.md#tae7966)). A Level
  Entity whose `recipe` Component was authored keeps its seed. The mapping is cosmetic only: the
  Gameplay Object proxy, its collider and the Critical Data are unchanged.
- `game.renderer.impostors.stats` reports species, card instances, atlas bytes and bake time;
  `RenderStats.owners` reports the Owner Batches, owners and owners drawn as their mesh.

The shipped Recipes with `impostor: true` are `tree.layered-oak`, `tree.layered-birch`,
`tree.fan-palm`, `bush.clump`, `fern.clump`, `mushroom.giant`, `cactus.column`, `rock.stack`,
`cliff.tier` and `rock.stepping-stone`.

## Nature Recipes

M21 adds nature Generators with soft, bevelled forms; each part names its Material Family and Bake
Recipe (PROC-36):

| Generator     | What it makes                                                                                                   |
| ------------- | --------------------------------------------------------------------------------------------------------------- |
| `plant@2`     | Adds `form` `layeredTree` (2–5 stacked scalloped leaf clumps), `fanPalm` and `fern`; the `plant@1` forms remain |
| `mushroom@1`  | Giant and small mushrooms: cap radius, scallops, spots, stem curve and bulge; vinyl cap, clay stem              |
| `cactus@1`    | Barrel and column cacti with arms, soft spike bumps and an optional flower crown                                |
| `rockStack@1` | `form` `stack` (rounded blocks), `cliffTier` (tiers with rolled grass lips) and `bones` (toy bones)             |
| `kitPiece@2`  | Adds Kit Piece kinds `scallopedLedge` and `roundedStoneLedge`; the `kitPiece@1` kinds remain                    |

`plant@2` and `kitPiece@2` are supersets of version 1 (the Generator registry holds one version per
name), so every Recipe that pinned version 1 now pins version 2.

The 18 shipped nature Recipes (Generator Presets, see `procgen:preview --all` for their contact
sheets): `tree.layered-oak`, `tree.layered-birch`, `tree.fan-palm`, `bush.clump`, `fern.clump`,
`flower.cluster`, `mushroom.giant`, `mushroom.small-cluster`, `cactus.column`, `cactus.barrel`,
`gourd.lobed`, `rock.stack`, `cliff.tier`, `rock.stepping-stone`, `kit.scalloped-ledge`,
`kit.rounded-stone-ledge`, `bones.toy` and `post.round-fence`. Use them like any Recipe (a `recipe`
Component, a scatter step's `place`, the editor's Recipe drops), or `extends` one in a Project
Recipe to change its params.

## Toy Figures

A **Toy Figure** is a skinned toy character generated from a seed and a spec (PROC-35, ANI-16,
[ADR 0128](adr/0128-toy-figures-share-one-rig-and-clip-set.md)). Put a `toyFigure` on an
Entity:

```json
{
  "id": "villager-3",
  "transform": { "position": { "x": 2, "y": 0, "z": -1 } },
  "toyFigure": { "archetype": "critter", "seed": 3 }
}
```

- **Spec.** Without `spec` the figure is `randomToyFigureSpec(seed, archetype)`. A full spec sets
  `archetype` (`humanoid`, a toy humanoid with chunky limbs and a big head; `critter`, a round
  blob body with stubby legs), `height` (0.4–2 m), the proportions `headScale`, `limbThickness`,
  `bodyRoundness` and `legLength` (0–1 around 0.5), `parts` by slot, `colors` (Palette Slots
  `body`, `accent`, `skin`, `face`) and `face` (`eyes` `dot`/`oval`/`button`, `mouth`
  `smile`/`line`/`open`). An invalid spec fails with [TAE7964](errors.md#tae7964).
- **Parts** (`FIGURE_PARTS`): hats `cap`, `beanie`, `straw-hat`, `crown`; hair `tuft`, `bob`,
  `bun`, `pigtails`; tools `wrench`, `spoon`, `flag`, `lantern`; backpacks `satchel`, `rucksack`,
  `basket`, `wind-up-key`. Parts are rigid on their bone.
- **Detail.** The figure is generated in the Generation Pool at the Quality's `figureDetail` and
  stays under `figureTriangles` (1 500 / 2 500 / 4 000 / 6 000); a Quality switch regenerates
  figures whose detail changes. Headless Games generate at detail 2. The same seed and spec always
  give the same mesh.
- **Rig and clips.** Both archetypes share the **Toy Rig**: 14 bones (`root`, `hips`, `spine`,
  `chest`, `neck`, `head`, upper arms and hands, upper legs and feet; `TOY_RIG_BONES`). One clip
  set, `TOY_FIGURE_CLIPS` (`idle`, `walk`, `run`, `jump`, `fall`, `land`, `hurt`, `victory`,
  `interact`, `carry`, `talk`), is authored once as bone rotations plus a hips height ratio and
  retargeted to each figure by scaling the hips track to its hip height (`retargetClip`).
- **Animation Graph.** A new `toyFigure` gets `model { asset: "mesh.toy-figure" }`,
  `animator { graph: "anim.toy-figure" }` and `toyFigureFace`. The built-in graph has the params
  `speed`, `grounded`, `verticalSpeed`, `carrying` (the carry layer's weight) and `talking`, and the
  triggers `hurt`, `victory` and `interact`. On a Character, `engine.toyFigureMotion` feeds
  `speed`, `grounded` and `verticalSpeed` from `characterState`, so a Player Character with a
  `toyFigure` walks, runs, jumps and lands without code. Fire the rest from gameplay:

```ts
import { fireAnimatorTrigger, setAnimatorParam } from "@toyart/engine";

fireAnimatorTrigger(world, hero, "victory");
setAnimatorParam(world, villager, "talking", true);
```

- **Your own graph.** Set `toyFigure.graph` to your own Animation Graph Asset whose `model` is
  `mesh.toy-figure`; it compiles against the Toy Rig and the clip durations like a glTF model's
  graph. A clip or graph that targets a bone the Toy Rig lacks fails with
  [TAE5013](errors.md#tae5013).
- **Face Decals.** Each figure has a 4 × 2 expression atlas (`neutral`, `blink`, `happy`, `hurt`,
  `surprised`, `talkA`, `talkB`, a spare) painted once per face style and shown on a curved quad on
  the head; switching expression is a uniform. An Animation Event named `face.<expression>` switches
  it and holds it (`happy` 1.2 s, `hurt` 0.6 s, `surprised` 0.8 s; `face.neutral` ends a hold).
  Between events a seeded blink shows every 2–5 s, and `talk` alternates `talkA`/`talkB` at 8 Hz.
  Reduced motion keeps blinks and shows a still `talkA`. The current expression is the visual
  Component `toyFigureFace { expression, holdS, blinkSeed }`.
- **Colliders** come from the Entity's own collider Component, never from the generated mesh.

`?level=toyFigureCrowd` in the sandbox shows 25 figures from seeds 1–25. A Game may still use
authored GLB characters; Quadrupeds and other archetypes are planned for v1.x.

## Pipeline Warm-up and load time

Every distinct node graph is a render pipeline, and compiling one mid-play is a visible hitch. The
**Pipeline Warm-up** (REN-41) runs behind the loading Screen after a Level's content is applied:

1. **Baking** ("Painting the toys…"): Generators and Toy Figures (`generation.whenIdle()`), then
   Texture Bakes and the Impostor atlases' cache lookups; since M23 the atlases the cache missed
   bake after the first playable Frame, like Texture Bake misses.
2. **Warming up** ("Getting ready…"): the shadow mode for the Level's camera rig, the environment
   map, `compileAsync` of the scene pass, then `WARM_UP_FRAMES` (3) hidden Frames with culling off
   through the real shadow passes and post graph, which compiles what `compileAsync` does not
   (shadow pipelines, post stages, skinned variants), one Frame to the canvas (its output
   format), and a wait until the GPU has compiled and drawn all of it, so play starts without a
   frozen Frame.

`game.renderer.stats.pipelines` is the live pipeline count and `pipelinesSinceWarmUp` the ones
created since; both show in `__toyart.perf()`. A count above the Quality's `pipelineBudget` after
warm-up logs [TAE2023](errors.md#tae2023). Keep the count low by varying content through data:
colours, bakes, grass density, Moods and expressions are uniforms and textures, never new graphs.

For Level loads after `start()` the loading Screen shows the phase under its progress bar.
`__toyart.generation.loadReport()` (dev and automation builds) returns the last Level load's
report: `meshesMs`, `bakesMs`, `figuresMs`, `impostorsMs`, `warmUpMs`, `totalMs`,
`firstPlayableMs`, the cache hits and misses, and `cache` (`"cold"`, `"warm"` when at least 80 %
of lookups hit, or `"off"`) (PERF-14). Since M23 it splits `warmUpMs` into `compileMs`,
`hiddenFramesMs` and `presentMs` where the renderer reports them; `deno task probe:load` prints
them for cold and warm opens on a real GPU ([performance.md](performance.md#probeload)). Budgets and their checks are in
[performance.md](performance.md#look-targets-m21).

## Render Time and frozen captures

`game.renderer.time` is the one clock every shader time input reads: wind and sway, grass, clouds,
water waves, film grain, motes and the visual phase of particles and emissive pulses. It advances
with the interpolated Tick time unless frozen:

```ts
game.renderer.time.freeze(12.5); // everything visual holds still at 12.5 s of render time
game.renderer.time.unfreeze();
```

`?frozen=<seconds>` freezes it from the first Frame (dev and automation builds). While frozen, the
renderer also holds Dynamic Resolution, disables Adaptive Quality and skips the Luminance Guard's
readback, so a capture is deterministic; visual cases with `"frozen": true` use this. Simulation
determinism still comes from `paused=1`, `seed` and `step(n)`. The flash overlay keeps the real
clock (Flash Limiter safety).

## Look Targets and the Art Review

Four **Look Target Levels** in the sandbox define "finished"
([look-targets.md](art-style/look-targets.md)); each is built only from Generators, Recipes, Kit
Pieces, bakes, Grass Fields, Shaft Cards and Toy Figures, at most 150 kB gzip of Level JSON and
Recipes:

| `?level=`     | Look Target          | Style and Mood                                  | Camera        |
| ------------- | -------------------- | ----------------------------------------------- | ------------- |
| `lookMeadow`  | LT-1 Mushroom Meadow | `storybook`, `golden-backlight`                 | side          |
| `lookGlade`   | LT-2 Forest Glade    | `diorama`, `misty-morning`                      | third person  |
| `lookVillage` | LT-3 Toy Village     | `diorama`, `warm-afternoon`                     | three-quarter |
| `lookDesert`  | LT-4 Desert Diorama  | `diorama`, `warm-afternoon` with a warmer grade | three-quarter |

They are frozen-time visual cases at every Quality (`look-<target>-<quality>`), plus dedicated
cases for expensive passes, a Mood blend, the figure crowd and an Impostor fade series.

The **Art Review** is the project owner's approval of the **Art Review sheet**:

```text
deno task art:sheet [--out apps/sandbox/art-sheet/out] [--renderer webgpu|webgl2]
                    [--qualities low,high,ultra] [--url <label>=<url>]... [--no-demo]
                    [--no-editor] [--strict] [--subjects <name>,...]
deno task art:sheet --merge <dir> [--out ...]
```

It builds and serves the sandbox, the demo and the examples app, captures every Look Target at each
Quality (frozen), the Toy Figure crowd, the demo's Levels, the default Screens and the editor shell
at 960 × 540, and writes `art-sheet.png` (rows per subject, columns per Quality), `art-sheet.json`
(the cell index) and every cell as its own PNG. `--url label=url` adds any running Game.
`--renderer` defaults to WebGPU in headed Chrome when a GPU adapter is found, else WebGL2
(SwiftShader). A Look Target Level that does not exist yet is drawn as "missing"; `--strict` fails
on it, and a page error fails with [TAE9724](errors.md#tae9724). `--subjects` captures a partial
sheet of the named subjects (building only the apps they need), and `--merge <dir>` composes the
partial sheets in the subfolders of `<dir>` into one. The sheet is captured on a real GPU and
attached to the pull request, not in CI; only the owner ticks the Art Review.

## WebGL2

Every M21 post and lighting node renders on the WebGL2 backend of `WebGPURenderer`, and
`render_nodes.e2e.ts` draws each one (SMAA, environment, god rays, contact shadows, cascades, PCSS,
bakes, Shaft Cards, grass, Impostors, figures) in a forced-WebGL2 smoke Frame in CI. There is
**no WebGL2 gap** that needs a `low` replacement today. Differences by design:

- `medium` on WebGL2 uses SMAA where WebGPU multisamples (the scene pass cannot multisample there).
- PCSS estimates blockers by comparing at two depths instead of reading raw depth, which is
  undefined for comparison textures on WebGL2; both backends use this one filter.
- The Impostor card shader flips atlas rows on WebGPU only; the WebGL2 path is checked by the smoke
  Frame but not yet by a GPU unit test.

Real-GPU WebGPU runs (frame times, compile hitches) are recorded on the reference machine with
`TOYART_E2E_WEBGPU=1`, not in CI.

## Errors

| Code                         | When                                                                                         |
| ---------------------------- | -------------------------------------------------------------------------------------------- |
| [TAE2021](errors.md#tae2021) | Environment map regeneration failed (probe only; warning, once)                              |
| [TAE2022](errors.md#tae2022) | A Texture Bake or Impostor bake failed to render (neutral bake; warning)                     |
| [TAE2023](errors.md#tae2023) | The Level's pipeline count after warm-up exceeds the Quality's `pipelineBudget` (warning)    |
| [TAE2024](errors.md#tae2024) | The Level's Texture Bakes exceed `textureBakeGpuBytes`; bakes were halved (warning)          |
| [TAE2025](errors.md#tae2025) | A `grassField` density grid does not match its size and `cellM` (field ignored)              |
| [TAE4015](errors.md#tae4015) | A Lighting Mood touches a section outside `MOOD_SECTIONS`, or `mood` names no key of `moods` |
| [TAE4016](errors.md#tae4016) | A style override names a Mood that no contributing Style Preset defines                      |
| [TAE5013](errors.md#tae5013) | A clip or graph targets a bone the Toy Rig does not have                                     |
| [TAE7963](errors.md#tae7963) | Invalid Texture Bake spec                                                                    |
| [TAE7964](errors.md#tae7964) | Invalid Toy Figure spec                                                                      |
| [TAE7965](errors.md#tae7965) | A generated figure exceeds its triangle budget (Generator bug)                               |
| [TAE9723](errors.md#tae9723) | Visual manifest version 1: migrate to version 2                                              |
| [TAE9724](errors.md#tae9724) | `art:sheet` capture failed                                                                   |
