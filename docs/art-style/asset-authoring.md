# Asset Authoring

Rules for **imported assets** (glTF/GLB meshes, textures, audio) and for **procedural recipes**, plus checklists and
prompt templates an AI agent can use. Supported import formats are fixed by [ADR 0018](../adr/0018-asset-formats-and-3d-first-representation.md): meshes glTF/GLB (skinned + animations,
Meshopt and Draco), textures PNG/JPG/WebP/KTX2 (Basis), audio OGG/MP3/WAV, music as audio or MIDI. No FBX/OBJ — convert
them to glTF first. The Asset registry lives in `@toyart/assets`, the mesh and texture loaders in `@toyart/render`, and
the import pipeline in `tools/assets/` ([ADR 0045](../adr/0045-asset-ids-sidecars-projects-and-a-three-free-registry.md),
[ADR 0046](../adr/0046-wasm-import-toolchain-with-committed-outputs.md)).

> Status (M04): the import tooling exists. `deno task assets:import` enforces the mesh rules below (all problems at once,
> TAE7101), compresses meshes with Meshopt, converts PNG to KTX2 and writes the Asset Manifest; see
> [Importing](#importing-deno-task-assetsimport). Since M14 it also imports audio (`.ogg`, `.mp3`, `.wav`: copied
> byte for byte, headers read, same-stem files grouped as alternates). Loudness normalization, thumbnails and image
> Paper Cutouts are not implemented yet; their rules below are the contract that tooling will enforce.

## Units, axes and pivots

| Rule       | Value                                                                                                                                                                                                                                                        |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Units      | 1 unit = 1 meter. Apply all scale transforms before export (root scale = 1).                                                                                                                                                                                 |
| Up axis    | +Y (glTF native).                                                                                                                                                                                                                                            |
| Forward    | Characters and directional props face **+Z** (glTF front). Side-scroller characters still face +Z in the file; the engine rotates them.                                                                                                                      |
| Pivot      | **Bottom center** of the footprint for characters, props, buildings and Kit Pieces (y = 0 is the floor contact). Kit pieces are sized to the 1 m grid so the pivot sits at a grid cell center. Hanging objects (lamps, signs) pivot at the attachment point. |
| Transforms | No negative scale. Rotations applied. One root node per asset.                                                                                                                                                                                               |
| Grid       | Kit pieces: exact multiples of 1 m (Diorama height steps 0.5 m, Storybook X/Y grid 0.5 m).                                                                                                                                                                   |

## Reference scale

| Object                             | Size                                     |
| ---------------------------------- | ---------------------------------------- |
| Player character                   | 1.0 m tall (Diorama), 1.1 m (Storybook)  |
| Adult NPC / creature               | 0.8–1.3 m                                |
| Door                               | 0.8 m wide × 1.4 m tall                  |
| House (small)                      | 3 × 3 m footprint, 3–4 m tall incl. roof |
| Tree                               | 2.5–4.5 m                                |
| Bush                               | 0.6–1.2 m                                |
| Kit block / ground tile            | 1 × 1 m                                  |
| Coin / small collectible           | 0.4 m diameter                           |
| Hand-held item (sword, wand, tool) | 0.5–0.8 m (1.2–1.5× oversized)           |
| Chest                              | 0.8 × 0.6 × 0.6 m                        |

## Meshes (glTF / GLB)

### Geometry budgets (triangles)

| Category                | High quality | Low / mobile | Notes                                          |
| ----------------------- | ------------ | ------------ | ---------------------------------------------- |
| Player character        | 6 000–12 000 | 3 000        | Smooth rounded silhouette matters most         |
| NPC / creature          | 3 000–8 000  | 1 500        |                                                |
| Small prop              | 300–1 500    | 150–500      |                                                |
| Medium prop / furniture | 800–3 000    | 400–1 000    |                                                |
| Kit block / tile        | 200–1 200    | 100–400      | Bevels cost triangles: 2–3 segments are enough |
| Building                | 3 000–10 000 | 1 500–4 000  |                                                |
| Tree                    | 1 500–5 000  | 600–1 500    |                                                |
| Whole visible scene     | ≤ 1.5 M      | ≤ 300 k      | Including instanced scatter                    |

Provide LODs (`_lod1`, `_lod2` at ~50 % and ~20 % triangles) for anything placed more than ~50 times or larger than 5 m.

### Topology and shading

- Rounded forms with real bevels (see [principles.md](principles.md#21-bevels-and-roundness)); smooth normals across
  bevels; hard normals only where a seam groove is intended.
- Avoid long thin triangles on curved silhouettes; silhouettes read best with even edge density.
- Vertex colors are allowed and encouraged for gradients and cavity AO (`COLOR_0`, linear).
- Max 4 bone influences per vertex; max 64 bones per character.
- Compression: prefer **Meshopt** (`EXT_meshopt_compression`); Draco accepted. Sources may be uncompressed: the importer
  writes Meshopt output; Draco sources are decoded and re-encoded unless their sidecar says `"compression": "keep"`.
- Keep UVs (`TEXCOORD_0`, in [0, 1]) on any mesh that may get a texture: the importer keeps them even when no glTF
  material references a texture, because a Prefab can bind one at runtime (`model.texture`).

### Materials

- Use glTF PBR metallic-roughness with `metallicFactor = 0` (painted metal ≤ 0.3).
- Allowed extensions: `KHR_materials_clearcoat`, `KHR_materials_sheen`, `KHR_materials_emissive_strength`,
  `KHR_materials_transmission` (gel water only), `KHR_texture_transform`.
- Tag every material with its **material family** (see [principles.md](principles.md#5-material-families)) in glTF
  `extras`: `{ "toyart": { "family": "vinyl" } }`. If absent, the importer falls back to the material name prefix,
  written with the family id exactly as the engine spells it (camelCase for multi-word families: `vinyl_`, `felt_`,
  `wood_`, `glossyPlastic_`, `paintedMetal_`, …), and finally to `vinyl`.
- Give every material a **Palette Slot** in the same extras: `{ "toyart": { "family": "vinyl", "color": "hero-primary" } }`.
  Without `color` the importer uses the base color factor as a hex color (sRGB), which does not follow palette swaps
  or Preset Blends, and warns with a slot suggestion.
- The engine replaces imported materials with toy materials keyed by family and color (plus the base-color map, if
  any), so assets always match the active preset.
- Prefer **flat base colors + vertex-color gradients** over painted textures. No baked lighting, no baked hard
  shadows; soft AO only (in vertex colors or an AO map).
- Max 3 materials per prop, 6 per character.

### Skinned characters and animation

| Rule             | Value                                                                                                                                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Skeleton root    | `root` at the pivot (floor), then `hips`                                                                                                                                                                                 |
| Bone names       | lower-case kebab: `hips`, `spine`, `chest`, `neck`, `head`, `shoulder-l`, `arm-upper-l`, `arm-lower-l`, `hand-l`, `leg-upper-l`, `leg-lower-l`, `foot-l` (`-r` for right); extras like `ear-l`, `tail-1..n`, `antenna-l` |
| Clip names       | `idle`, `walk`, `run`, `jump-start`, `jump-air`, `fall`, `land`, `hurt`, `interact`, `victory`, `fidget-1..n`                                                                                                            |
| Clip rate        | authored at 30 fps (engine interpolates); root motion off (the engine moves the character)                                                                                                                               |
| Interpolation    | LINEAR or STEP only; cubic-spline (`CUBICSPLINE`) clips are rejected at import (bake them to linear at 30 fps)                                                                                                           |
| Rest pose        | must equal the bind pose (apply the armature's rest pose before export); the importer checks it within 1e-4                                                                                                              |
| Loops            | `idle`, `walk`, `run`, `jump-air`, `fall` must loop seamlessly                                                                                                                                                           |
| Squash & stretch | do **not** bake into clips; the engine adds it procedurally (see preset files)                                                                                                                                           |
| Faces            | eyes/mouth as separate meshes or texture atlas frames named `eyes-open`, `eyes-closed`, `eyes-happy`, `mouth-smile`, …                                                                                                   |

## Textures

| Rule            | Value                                                                                                 |
| --------------- | ----------------------------------------------------------------------------------------------------- |
| Max size        | 1024² for characters, 512² for props, 256² for small props, 2048² only for shared atlases             |
| Texel density   | ~256 px/m for props, ~512 px/m for characters (detail is procedural, so lower is fine)                |
| Color space     | base color + emissive: sRGB; normal, roughness, AO: linear                                            |
| Shipping format | KTX2: UASTC for normal maps, ETC1S for color; PNG/WebP accepted during development                    |
| Content         | Flat colors, soft gradients, simple shapes (dots, stripes); no photos, no grime, no text/logos        |
| Normal maps     | Only for broad soft forms (seams, quilting); micro detail comes from the procedural nodes             |
| Alpha           | Paper-craft cutouts use alpha-tested (`alphaMode: MASK`, cutoff 0.5) with the edge thickness geometry |
| No pixel art    | No pixel-art sprites or nearest-neighbor filtered textures; always mipmapped, linear filtering        |

### Paper-craft cutouts

Cutouts are a secondary renderable ([principles §5.2](principles.md#52-paper-craft-cutouts-secondary-renderable)).
Import them either as a glTF with the card already extruded (front face + side wall, pivot at the bottom edge center)
or as a PNG/WebP/KTX2 image with a sidecar `*.cutout.json`
(`{ "heightM": 2.5, "edgeThicknessM": 0.03, "outlinePx": 1 }`), from which the importer builds the card mesh by
tracing the alpha mask at cutoff 0.5 (simplified to ≤ 64 outline points). Texture: 256 px per meter of card height,
max 2048², painted flat colors with a 2–4 mm lighter edge band; name them `fx-` (VFX), `prop-` or `env-` (layers).
Vector and generated cutouts exist since M03 (`paperCutout`); the image path with `*.cutout.json` is deferred to M08.

## Audio

| Rule        | Value                                                                                                                                                    |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Formats     | OGG Vorbis preferred (quality 5–6), MP3 accepted, WAV for source/editing; same-stem files are one Asset (alternates)                                     |
| Sample rate | 48 kHz                                                                                                                                                   |
| Channels    | SFX mono (spatialized); music and ambience stereo                                                                                                        |
| Loudness    | SFX normalized to −10 dBFS peak; music stems −18 LUFS integrated each; trim silence (≤ 5 ms lead-in)                                                     |
| Loops       | Sample-accurate loop points; music loops include tempo/bar metadata in the sidecar's `import.audio` (`bpm`, `beatsPerBar`, `loopStartBar`, `loopEndBar`) |
| MIDI        | Format 0 or 1, General MIDI program numbers, tempo map included; played through the Toy Instruments ([MIDI](#midi))                                      |
| Style       | See [audio-style.md](audio-style.md); no realistic violent sounds                                                                                        |

An audio source gets the Asset ID `audio.<kebab-stem>` on its first import (`garden-music.wav` →
`audio.garden-music`). Its sidecar is `<file>.asset.json` (or `<stem>.asset.json`, which suits a group of alternates);
besides `asset` and `aliases`, only `import.audio` is hand-written. Every field is optional and copied into the Asset
Manifest, where `game.audio` reads it as the sound's defaults (M14 §4.2):

```json
{
  "$schema": "../../../../../schemas/asset-sidecar.schema.json",
  "type": "assetSidecar",
  "formatVersion": 1,
  "asset": "audio.garden-music",
  "import": {
    "audio": { "beatsPerBar": 4, "bpm": 96, "bus": "music", "loop": true }
  }
}
```

| `import.audio` field            | Meaning                                                                                                         |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `bus`                           | `music`, `sfx` (default), `ui`, `ambience` or `voice`                                                           |
| `loop`                          | Loops by default (music defaults to true)                                                                       |
| `loopStartS`, `loopEndS`        | Loop points in seconds                                                                                          |
| `bpm`, `beatsPerBar`            | Tempo (20–300) and meter (default 4): music sync to the next beat or bar                                        |
| `loopStartBar`, `loopEndBar`    | Loop points in bars, used when `bpm` is set and the seconds are absent                                          |
| `volumeDb`                      | Trim, −60..12 dB                                                                                                |
| `pitchJitter`, `volumeJitterDb` | Per-play variation: playback-rate fraction 0..0.5, ±dB 0..12                                                    |
| `maxVoices`, `priority`         | Per-sound voice limit (1..32, default 8) and priority 0..255 (default by Bus)                                   |
| `caption`, `speaker`            | String Table keys for Subtitles; `captionKind` `speech` or `sound` (default: `speech` on `voice`, else `sound`) |

Invalid values fail the import with TAE7111–TAE7114 ([errors.md](../errors.md)); [audio.md](../audio.md) shows how
sounds are played.

Stems for an adaptive Music Score ([music.md](../music.md#stems)) are ordinary `audio` Assets: author each at the
score's tempo, exactly as long as its Music Section (a stem shorter by more than 10 ms is padded and logs TAE9812),
starting on the downbeat with no lead-in, and with every stem of a section the same length so they loop together.

### MIDI

A `.mid` or `.midi` file under `content/source/` is a `midi` Asset, `midi.<kebab-stem>` (`shop-tune.mid` →
`midi.shop-tune`). The importer copies it unchanged and checks only the header; the runtime parses it on first play
([music.md](../music.md#midi)). Its sidecar holds the Asset ID and `aliases`; MIDI has no `import` settings:

```json
{
  "type": "assetSidecar",
  "formatVersion": 1,
  "asset": "midi.shop-tune"
}
```

| Rule        | Value                                                                                                             |
| ----------- | ----------------------------------------------------------------------------------------------------------------- |
| Format      | Standard MIDI File format 0 or 1 with a ticks-per-quarter-note division; format 2 and SMPTE timing fail (TAE7115) |
| Size        | At most 1 MiB and 20 000 notes                                                                                    |
| Tempo, time | Tempo changes are followed; only the first time signature counts (3/4 and 6/8 give 3 beats per bar)               |
| Instruments | One General MIDI program per channel picks the nearest Toy Instrument; channel 10 is the felt drum kit            |
| Ignored     | Controllers (volume, pan, sustain pedal), pitch bend, aftertouch, sysex and other meta events                     |
| Range       | Notes outside an instrument's range fold by octaves; held notes (kazoo, flute, pad) last at most 2 s              |
| Loop        | The whole file loops by default; end it on a bar line so the loop stays in time                                   |
| Melodies    | Original tunes only                                                                                               |

A header the importer cannot accept (not `MThd`, format 2, SMPTE division, no complete `MTrk`, a truncated chunk, over
1 MiB) fails with TAE7115.

## Naming

Lower-case kebab-case, ASCII only, no spaces. Pattern: `<category>-<name>[-<variant>][-<nn>].<ext>`.

| Category prefix | Examples                                          |
| --------------- | ------------------------------------------------- |
| `char-`         | `char-hero.glb`, `char-villager-baker.glb`        |
| `prop-`         | `prop-barrel-wood-01.glb`, `prop-lamp-post.glb`   |
| `kit-`          | `kit-block-grass-2x1.glb`, `kit-cliff-corner.glb` |
| `env-`          | `env-tree-puffy-03.glb`, `env-rock-pebble-02.glb` |
| `fx-`           | `fx-star.glb`, `fx-puff.glb`                      |
| `tex-`          | `tex-soil-dots.ktx2`, `tex-hero-face-atlas.png`   |
| `sfx-`          | `sfx-door-wood-open-01.ogg`                       |
| `mus-`          | `mus-village-day-base.ogg`, `mus-village-day.mid` |
| `amb-`          | `amb-meadow-birds.ogg`                            |

Inside glTF: node names kebab-case; materials `<family>_<color-or-purpose>` (e.g. `felt_grass`, `wood_light`,
`vinyl_skin`, `glossyPlastic_shell`).

## Importing (`deno task assets:import`)

- **Where files go.** Put source files under a Project's Content Folder, `apps/<app>/content/source/`. The importer
  writes `content/imported/<asset id>.glb|ktx2` and `content/assets.manifest.json`; commit all three.
- **Asset IDs.** A binary source gets its Asset ID once, from its file name with the type prefix
  (`char-windup-toy.glb` → `mesh.char-windup-toy`, `felt-dots.png` → `texture.felt-dots`), written into an
  auto-created **sidecar** `<file>.asset.json` next to it (never `*.meta`). Commit the sidecar: from then on it is the
  source of truth for the ID and holds the import settings. Level, Prefab and Animation Graph files carry their own
  `"id"`.
- **Renaming a file.** Rename the source and its sidecar together and the ID stays. A source renamed without its sidecar
  is re-paired by its unchanged hash; a sidecar whose source is gone is an error (TAE7107).
- **Renaming an Asset on purpose.** Give it its new ID and keep the old one resolvable: list it in the sidecar's
  `aliases` (binary Assets) or the document's `formerIds` (Levels, Prefabs, graphs). References to the old ID load
  with a deprecation warning (TAE7013) until `deno task assets:import --migrate` rewrites them.
- **Checks.** A second run changes no byte. `deno task assets:check` (in CI) re-encodes in memory and fails when an
  output would change, a document is not in canonical form, or a Level or Prefab references something missing (TAE7108).
  Unsupported formats (FBX, OBJ, DAE, 3DS, BLEND, MAX, STL, PLY, USD) fail with conversion steps (TAE7010); PNG must be
  8-bit RGB or RGBA, non-interlaced (TAE7102); JPG and WebP are copied as they are with a warning.

## Procedural recipes

Procedural assets are **Recipes**: `recipe` Data Documents (`*.recipe.json`, canonical JSON, written by code, the
editor or by hand) that name a Generator and its params, or a list of steps. **Critical** generators (terrain, layouts,
collision, spawns, loot) run in C# on the server; **cosmetic** generators (decor meshes, scatter, Kit Pieces,
buildings) run in TS on the client, in the Generation Pool
([ADR 0017](../adr/0017-critical-server-cosmetic-client-generation.md),
[ADR 0077](../adr/0077-recipes-and-generator-presets-are-data-documents.md)). A Recipe is deterministic for its
Generator, Generator Version, params and seed. The binding format is
[m11-runtime-api.md §6.1](../architecture/m11-runtime-api.md); the JSON Schema is `schemas/recipe.schema.json` (each
Project also gets `content/schemas/recipe.schema.json`).

A single-Generator Recipe (here a Project's own tree that starts from a shipped Generator Preset):

```jsonc
{
  "$schema": "../schemas/recipe.schema.json",
  "id": "recipe.tree-tall-pine", // Project Recipes only: the Asset ID, recipe.<kebab of the name>
  "type": "recipe",
  "formatVersion": 1,
  "name": "tree.tall-pine", // <kind>.<name>, equals the file name before ".recipe.json"
  "doc": "A tall, narrow fir.",
  "tags": ["tree"],
  "generator": "plant", // a registered Generator; null for a step Recipe
  "generatorVersion": 1, // the Generator Version the params were written for (TAE7907 when it differs)
  "extends": "tree.cone-fir", // start from this Recipe's params (same Generator); null for none
  "seed": null, // a uint32, or null: whoever places the Recipe supplies the seed
  "params": {
    "height": [5, 6], // a [min, max] pair is sampled with the seed (integers inclusive)
    "canopySlot": "canopy-dark" // colors are Palette Slots, never hex
  },
  "steps": []
}
```

Params resolve in this order: the Generator's defaults, the `extends` chain (root first), the Recipe's `params`, then
the placing Entity's `recipe.overrides`. Unknown params, bad ranges and a name that does not match the file are
TAE7904; an `extends` loop is TAE7908.

A **step Recipe** has `"generator": null`, `"generatorVersion": null`, `"extends": null`, empty `params` and a
non-empty `steps` list. Each step runs one Generator (`"side": "cosmetic"`, or `"critical"` for server steps from M12)
and can place single-Generator Recipes on the points it outputs:

```jsonc
{
  "id": "trees", // camelCase, unique in the Recipe
  "side": "cosmetic",
  "generator": "decorScatter",
  "generatorVersion": 1,
  "params": { "minDistance": 4, "margin": 1 },
  "input": { "points": null, "avoid": [] }, // earlier steps' points, or footprints to keep clear
  "place": [
    { "recipe": "tree.round-oak", "weight": 2, "variants": 3 }, // variants: distinct meshes, shared by instances
    { "recipe": "rock.boulder", "weight": 1, "variants": 2, "variation": { "scale": 0.25 } }
  ]
}
```

**Generator Presets** are seed-less single-Generator Recipes shipped in `packages/procgen/presets/` and referenced by
name like Style Presets: trees (`tree.round-oak`, `tree.cone-fir`, `tree.lollipop`), `bush.round`, `flower.daisy`,
`grass.tuft`, rocks (`rock.boulder`, `rock.flat-stone`, `rock.pebble-cluster`), buildings (`house.cottage`,
`house.tower`), `bridge.plank`, `scatter.meadow` and the Kit Sets (`kit.*`, Generator Presets of `kitPiece`). A Project
adds its own Recipes anywhere under its Content Folder; a name used by both is TAE7906. `deno task catalog --project

<dir>` lists them.

Recipe rules:

- Colors reference **Palette Slot** ids (kebab-case, as listed in the preset palette tables), never raw hex, and there
  is no style block: render resolves the slots against the active Style Preset, so a palette change recolors without
  regenerating.
- Decor Generator Presets never use the reserved gameplay slots (`hero-primary`, `collectible`, `hazard`,
  `hazard-stripe`).
- Every numeric param has a default and bounds in the Generator's param schema; a `[min, max]` pair must lie inside
  them.
- Generators apply the bevel table, vertical gradient and vertex AO from [principles.md](principles.md).
- Keep params few (≤ 12) and named for what they look like (`canopyCount`), not how they are computed (`octaves2`).
- Changing what a Generator outputs for the same inputs bumps its Generator Version; Recipes written for the old one
  fail with TAE7907 until their params are reviewed and `generatorVersion` is bumped.

Look at a Recipe before placing it, and bake it when a hand-finished mesh is wanted:

```sh
# Contact sheet PNG (+ .json with seeds, triangles and mesh hashes), drawn without a GPU (ADR 0081)
deno task procgen:preview tree.round-oak --seed 42 --count 9 --style storybook --project apps/demo
deno task procgen:preview --all --out apps/sandbox/e2e/out/procgen   # one sheet per Recipe (CI artifact)

# GLB with Bake Metadata (Recipe, Generator Version, seed, params, mesh hash); imports like any source mesh
deno task procgen:bake house.cottage --seed 7 --override floors=2 --out apps/demo/content/source/env-cottage.glb
deno task procgen:bake --verify apps/demo/content/source/env-cottage.glb   # exit 1 unless it regenerates identically
```

A baked GLB has one material per Material Family and Palette Slot, named `<family>_<slot>` with
`extras.toyart { family, color }`, so the importer's material rules apply to it like to any exported mesh. Name it by
the naming table (its file-name prefix picks the triangle budget the importer checks).

### Level Recipes (M12)

A Level can name one step Recipe as its **Level Recipe** (`settings.recipe`): its critical steps
(`terrain`, `layout`, `placements`) run on the Game server and decide gameplay; its cosmetic steps
dress the result on each client. Dress terrain with `terrainDressing` (felt mesh, skirts, Palette
Slots per material) and scatter with `decorScatter` (`onLayout: "avoid"` keeps a meadow off the
paths). Gameplay Objects name their visual Recipe (`tree.round-oak`, `rock.boulder`); collision comes
from their Proxy, never from the mesh, so a visual Recipe may change freely. Keep a Proxy close to
the visual's footprint: a tree's capsule about the trunk and lower crown, a rock's sphere its body.
Guide: [critical-generators.md](../critical-generators.md).

## Checklists

**Imported mesh**

- [ ] 1 unit = 1 m, +Y up, faces +Z, pivot bottom center, root scale 1
- [ ] Size matches the reference scale table (props 1.2–1.5× oversized)
- [ ] All edges beveled per the bevel table; silhouette readable at 64 px
- [ ] Within the triangle budget; LODs for frequent or large objects
- [ ] Metalness 0; every material tagged with a family; ≤ 3 materials per prop
- [ ] No baked lighting or hard shadows; textures within size limits, correct color spaces
- [ ] Every material has `extras.toyart.family` and a Palette Slot in `extras.toyart.color`
- [ ] Characters: bone and clip names match; loops seamless; no baked squash & stretch; LINEAR or STEP clips; rest pose =
      bind pose
- [ ] Imported with `deno task assets:import`; sidecar, imported file and manifest committed
- [ ] File name follows the naming pattern

**Procedural recipe**

- [ ] `generator`, `version`, `seed` present; same input → same output
- [ ] Colors are palette slot names
- [ ] Output passes the pick-up, squint and grayscale tests ([principles.md](principles.md#1-core-idea))
- [ ] Gameplay objects pass the ΔL ≥ 0.15 readability rule ([principles §3.5](principles.md#35-gameplay-readability-and-color-vision-safety))
- [ ] Critical vs cosmetic placement correct (critical never generated on the client)

**Audio**

- [ ] Correct format, 48 kHz, mono SFX / stereo music
- [ ] Sidecar `import.audio` sets the Bus, looping and, for music, `bpm` and `beatsPerBar`
- [ ] Loudness normalized; silence trimmed; loop metadata for music
- [ ] Sounds belong to the toy palette (no harsh, distorted or violent sounds)
- [ ] Stems: at the score's tempo, exactly one Music Section long, no lead-in
- [ ] MIDI: format 0 or 1, GM programs per channel, drums on channel 10, ends on a bar line, an original tune

## AI prompt templates

Use these when an AI agent (or a human using an AI tool) generates assets or recipes. Fill the `<…>` slots. Never
mention existing commercial games, franchises or characters; describe looks with the vocabulary below.

**Procedural mesh recipe**

```text
Write a ToyArtEngine procedural recipe (JSON, "$type": "toyart.recipe") for generator "<generator-name>".
Object: <what it is>, for the "<diorama|storybook>" preset.
Look: handmade toy, material family "<family>", chunky rounded silhouette, bevel radius <N>% of the smallest
dimension, slightly wider at the base, one dominant mass plus 1–2 secondary shapes, 1.2–1.5x oversized if it is a prop.
Size: <height> m, pivot bottom center, fits the 1 m grid.
Colors: use only palette slots <slot names>; vertical gradient top +0.06 L, bottom -0.10 L.
Expose at most 12 params with [min, max] ranges and defaults. Output only the JSON.
```

**Texture or pattern**

```text
Create a seamless <size>px texture for a ToyArtEngine "<family>" material: <pattern, e.g. dots on soil>.
Style: flat hand-painted toy look, soft gradients, simple rounded shapes, no photographic detail, no grime, no text.
Colors: <hex values from the preset palette>. Pattern scale: <cells per meter>. Keep contrast low (±0.05 lightness)
except for the pattern shapes themselves.
```

**Concept reference image (for humans; not shipped)**

```text
A handmade toy miniature of <subject>, made of <painted vinyl / flocked felt / lacquered wood / glazed ceramic>,
rounded beveled shapes, chunky silhouette, soft warm key light, cool violet-blue colored shadows, pastel-saturated
palette (<hex list>), <tilt-shift tabletop view from a high angle | side view on a 2.5D stage>,
gentle ambient occlusion, subtle rim light, no text, no logos.
```

**SFX preset**

```text
Design a ToyArtEngine SFX preset for "<event>" in family "<plink|pop|boing|feltThump|woodClack|paperRustle|…>".
Give: voice/wave, attack/sustain/decay in ms, start/end pitch in Hz, slide/vibrato, filter, jitter ranges.
Toy-like, short (< 400 ms unless noted), no harsh or distorted tones. Output JSON matching audio-style.md fields.
```

**Music pattern**

```text
Write a <4|8>-bar ToyArtEngine music pattern for mood "<mood>" at <bpm> BPM in <key> <mode>.
Layers: base (pad + bass), rhythm, melody, sparkle. Instruments from audio-style.md (e.g. marimba lead,
pizzicato bass, glockenspiel sparkle, shaker). Melody mostly stepwise, chord tones on beats 1 and 3,
progression <e.g. I–V–vi–IV>. Output as note events per layer (bar, beat, pitch, duration, velocity).
```
