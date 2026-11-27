# Asset Authoring

Rules for **imported assets** (glTF/GLB meshes, textures, audio) and for **procedural recipes**, plus checklists and
prompt templates an AI agent can use. Supported import formats are fixed by [ADR 0018](../adr/0018-asset-formats-and-3d-first-representation.md): meshes glTF/GLB (skinned + animations,
Meshopt and Draco), textures PNG/JPG/WebP/KTX2 (Basis), audio OGG/MP3/WAV, music as audio or MIDI. No FBX/OBJ — convert
them to glTF first. Loaders and the import pipeline live in `@toyart/assets`.

> Status: the engine is in scaffold stage. Tooling mentioned as "planned" (for example an asset checker) does not exist
> yet; the rules below are the contract it will enforce.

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
- Compression: prefer **Meshopt** (`EXT_meshopt_compression`); Draco accepted.

### Materials

- Use glTF PBR metallic-roughness with `metallicFactor = 0` (painted metal ≤ 0.3).
- Allowed extensions: `KHR_materials_clearcoat`, `KHR_materials_sheen`, `KHR_materials_emissive_strength`,
  `KHR_materials_transmission` (gel water only), `KHR_texture_transform`.
- Tag every material with its **material family** (see [principles.md](principles.md#5-material-families)) in glTF
  `extras`: `{ "toyart": { "family": "vinyl" } }`. If absent, the importer falls back to the material name prefix
  (`vinyl_`, `felt_`, `wood_`, …) and finally to `vinyl`. The engine replaces imported materials with family node
  materials (keeping base color, maps and the authored factors as overrides), so assets always match the active preset.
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

## Audio

| Rule        | Value                                                                                                                                                |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Formats     | OGG Vorbis preferred (quality 5–6), MP3 accepted, WAV for source/editing                                                                             |
| Sample rate | 48 kHz                                                                                                                                               |
| Channels    | SFX mono (spatialized); music and ambience stereo                                                                                                    |
| Loudness    | SFX normalized to −10 dBFS peak; music stems −18 LUFS integrated each; trim silence (≤ 5 ms lead-in)                                                 |
| Loops       | Sample-accurate loop points; music loops include tempo/bar metadata in a sidecar `*.audio.json` (`bpm`, `beatsPerBar`, `loopStartBar`, `loopEndBar`) |
| MIDI        | Type 0 or 1, General MIDI program numbers; tempo map included; played through the procedural synth                                                   |
| Style       | See [audio-style.md](audio-style.md); no realistic violent sounds                                                                                    |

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
`vinyl_skin`).

## Procedural recipes

Procedural assets are JSON recipes (written by code or the editor) interpreted by generators. **Critical** generators
(terrain, layouts, collision, spawns, loot) run in C# on the server; **cosmetic** generators (decor meshes, textures,
SFX, music variation) run in TS on the client ([ADR 0017](../adr/0017-critical-server-cosmetic-client-generation.md)). Recipes are deterministic for a given `generator`, `version`
and `seed`.

```jsonc
{
  "$type": "toyart.recipe", // fixed marker
  "generator": "tree-puffy", // registered generator name
  "version": 1, // bump when output changes for the same params
  "seed": 4211,
  "style": { "family": "felt" }, // no palette here: colors resolve against the active preset
  "params": {
    "height": [2.5, 4.0], // ranges are sampled with the seed
    "trunkRadius": [0.18, 0.25],
    "canopyCount": [2, 4],
    "canopyRadius": [0.8, 1.3],
    "canopyNoise": 0.06,
    "colors": { "trunk": "wood", "canopy": ["canopy-light", "canopy", "canopy-dark"] }
  }
}
```

Recipe rules:

- Colors reference **palette slot ids** (kebab-case, as listed in the preset palette tables), never raw hex, so recipes
  follow the active preset and transformation events. A slot missing in the active palette falls back to the
  nearest slot of the same group and logs a warning.
- Decor recipes never use the reserved gameplay slots (`hero-primary`, `collectible`, `hazard`, `hazard-stripe`).
- Every numeric param has a documented default and range in the generator's doc comment; ranges are `[min, max]`.
- Generators must apply the bevel table, vertical gradient and vertex AO from [principles.md](principles.md).
- Output names follow the naming table (e.g. a generated tree registers as `env-tree-puffy` with variant = seed).
- Keep params few (≤ 12) and named for what they look like (`canopyCount`), not how they are computed (`octaves2`).

## Checklists

**Imported mesh**

- [ ] 1 unit = 1 m, +Y up, faces +Z, pivot bottom center, root scale 1
- [ ] Size matches the reference scale table (props 1.2–1.5× oversized)
- [ ] All edges beveled per the bevel table; silhouette readable at 64 px
- [ ] Within the triangle budget; LODs for frequent or large objects
- [ ] Metalness 0; every material tagged with a family; ≤ 3 materials per prop
- [ ] No baked lighting or hard shadows; textures within size limits, correct color spaces
- [ ] Characters: bone and clip names match; loops seamless; no baked squash & stretch
- [ ] File name follows the naming pattern

**Procedural recipe**

- [ ] `generator`, `version`, `seed` present; same input → same output
- [ ] Colors are palette slot names
- [ ] Output passes the pick-up, squint and grayscale tests ([principles.md](principles.md#1-core-idea))
- [ ] Gameplay objects pass the ΔL ≥ 0.15 readability rule ([principles §3.5](principles.md#35-gameplay-readability-and-color-vision-safety))
- [ ] Critical vs cosmetic placement correct (critical never generated on the client)

**Audio**

- [ ] Correct format, 48 kHz, mono SFX / stereo music
- [ ] Loudness normalized; silence trimmed; loop metadata for music
- [ ] Sounds belong to the toy palette (no harsh, distorted or violent sounds)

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
