# Shared Toy-Art Principles

These rules apply to **every** ToyArtEngine game regardless of preset. Presets ([diorama.md](diorama.md),
[storybook.md](storybook.md)) only change the values. Numbers are starting defaults; ranges are the safe tuning window.

Contents: [1 Core idea](#1-core-idea) · [2 Shape language](#2-shape-language) · [3 Color](#3-color) ·
[4 Lighting rig](#4-lighting-rig) · [5 Material families](#5-material-families) ·
[6 Surface gradients and micro detail](#6-surface-gradients-and-micro-detail) · [7 Outlines and rim](#7-outlines-and-rim) ·
[8 Post-processing](#8-post-processing) · [9 Animation](#9-animation) · [10 VFX](#10-vfx-language) ·
[11 UI](#11-ui-htmlcss) · [12 Do's and don'ts](#12-dos-and-donts)

## 1. Core idea

The player is looking at **a miniature world made of real, handmade toys**. Three tests decide whether something fits:

| Test           | Question                                                                          | Fails when…                                        |
| -------------- | --------------------------------------------------------------------------------- | -------------------------------------------------- |
| Pick-up test   | Could this be a physical toy or craft object on a table?                          | Photo textures, realistic grime, metal-heavy looks |
| Squint test    | Blurred to 1/8 resolution, do the big shapes and color blocks still read?         | Noisy detail, many small color areas, low contrast |
| Grayscale test | In grayscale, do characters and interactive objects separate from the background? | Character value equals ground value                |

## 2. Shape language

### 2.1 Bevels and roundness

Every edge is rounded. Bevel radius scales with the object's **smallest bounding-box dimension** `d`.

| Object class                      | Bevel radius  | Range   | Minimum | Bevel segments (high / low quality) |
| --------------------------------- | ------------- | ------- | ------- | ----------------------------------- |
| Characters, creatures             | fully rounded | —       | —       | smooth (subdivided) / 8-sided       |
| Small props (< 0.5 m)             | 15 % of `d`   | 10–25 % | 1 cm    | 3 / 2                               |
| Medium props, furniture (0.5–2 m) | 10 % of `d`   | 6–15 %  | 3 cm    | 3 / 2                               |
| Building blocks, kit pieces (1 m) | 8 % of `d`    | 5–12 %  | 5 cm    | 3 / 1                               |
| Buildings, cliffs, large terrain  | 4 % of `d`    | 3–8 %   | 10 cm   | 2 / 1                               |

Rules:

- **No razor edges.** A visible 90° edge without bevel is a bug. Rounded edges catch the key light and create the
  characteristic soft highlight line.
- Prefer **capsules, spheres, rounded boxes, tori, tapered cylinders and blobs** (metaball-like unions) as primitives.
- Flat faces may bulge slightly outward (0.5–2 % of face size) so they look molded or stuffed, not machined.
- Corners of procedural kit pieces use the same radius on all edges of one piece, so neighboring pieces read as a set.

### 2.2 Silhouettes and proportions

| Rule                 | Value / guidance                                                                                                  |
| -------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Chunky silhouettes   | Thinnest visible part of a prop ≥ 6 % of its height (no wire-thin poles; a fence post 1 m tall is ≥ 6 cm thick).  |
| Readable at distance | Characters and interactive objects recognizable as filled silhouettes at 64 px tall.                              |
| Big-medium-small     | Each model has one dominant mass (~60 % of volume), one secondary (~30 %), small details (~10 %).                 |
| Oversized props      | Hand-held and interactive props are 1.2–1.5× their "real" size relative to characters.                            |
| Simplified details   | Model details as separate chunky shapes (a button is a disc 1/10 of the object's width), never as fine engraving. |
| Slight imperfection  | Non-grid objects get ±2–4° random tilt and ±5 % scale variation so the world feels hand-placed.                   |
| Taper and weight     | Objects are a little wider at the bottom (trunks, houses, pots) so they look stable and heavy-for-their-size.     |

Character proportions are preset-specific (Diorama: chibi, head 1/3–1/2 of height; Storybook: rounded mascot, head
~40 %). See the preset files.

## 3. Color

### 3.1 Working space

- Store colors as sRGB hex. Do all mixing, gradients, hue shifts and blending in **OKLab** (lerp) / **OKLCH**
  (hue rotations). Lerping raw sRGB produces muddy, gray midpoints and is not allowed for style blending.
- Rendering runs in linear space with `NeutralToneMapping` (it keeps saturated colors saturated; avoid ACES for this
  style because it desaturates and shifts bright hues).

### 3.2 Value and chroma ranges (OKLCH)

| Element                          | Lightness L     | Chroma C  | Notes                                                                                               |
| -------------------------------- | --------------- | --------- | --------------------------------------------------------------------------------------------------- |
| Darkest allowed color ("ink")    | 0.22–0.36       | 0.03–0.10 | Deep violet/blue-gray (hue 270–315°), never `#000000`                                               |
| Shadowed surfaces (rendered)     | ≥ 55 % of lit L | ≥ lit C   | Shadows keep or gain chroma                                                                         |
| Environment base colors          | 0.62–0.90       | 0.06–0.16 | Diorama upper half of range in L, Storybook upper half in C. Shade-ramp darks may go down to 0.50   |
| Characters / interactive accents | 0.40–0.85       | 0.12–0.24 | Must differ from the background behind them by **≥ 0.15 L** (hue never counts on its own, see §3.5) |
| Brightest surface color          | ≤ 0.97          | any       | Regular albedo                                                                                      |
| "White" slots                    | ≤ 0.99          | ≤ 0.03    | Only foam, clouds, UI panels and paper cores; never `#FFFFFF`                                       |
| Pure white `#FFFFFF`             | 1.0             | 0         | Only light colors, rim, specular, sparkle emissive and UI text on dark — never an albedo            |

### 3.3 Palette construction

Build every palette (Level, biome, Style Preset) from these slots. Preset files give concrete hex values.

| Slot         | Count | Purpose                                                  | Rule                                                         |
| ------------ | ----- | -------------------------------------------------------- | ------------------------------------------------------------ |
| Key hue      | 1     | Dominant environment color (grass, sand, snow…)          | Covers ~60 % of the frame                                    |
| Support hues | 2     | Earth/wood/stone + water/sky                             | ~30 % of the frame; within ±90° of key hue or its complement |
| Accents      | 2–4   | Roofs, flowers, collectibles, characters                 | ~10 % of the frame; highest chroma in the scene              |
| Neutrals     | 2–3   | Cream, warm paper, warm gray                             | Always warm (hue 60–90°), never neutral gray                 |
| Ink          | 1     | Darkest value: eyes, outlines, text                      | Hue 270–315°, L 0.22–0.36                                    |
| Shadow tint  | 1     | Hue shadows and AO are pulled toward                     | Hue 250–305°, C 0.08–0.18 (its lightness is ignored, §3.4)   |
| Rim / sky    | 1     | Rim highlight + hemisphere sky                           | Light, slightly cool (hue 220–255°)                          |
| Gameplay     | 4     | `hero-primary`, `collectible`, `hazard`, `hazard-stripe` | Reserved: never used by background or decor (§3.5)           |

Palette slot ids are **kebab-case** (`felt-grass`, `canopy-light`, `hero-primary`). Recipes, level files and
`styleOverride` components reference these ids, never raw hex, so content follows preset changes and transformation
events.

Rules:

- **60 / 30 / 10** split between key / support / accent by screen area.
- **Warm light, cool shadow:** lit surfaces shift toward hue ~70° (warm), shadowed surfaces toward the shadow tint.
- Each shade ramp (light → mid → dark) of one material shifts hue by 10–25°: lights toward yellow, darks toward
  blue/violet. Example foliage ramp: `#9BD36A → #5DB462 → #2F7D5C`.
- Adjacent large areas differ by ≥ 0.08 L or ≥ 30° hue so the squint test passes.
- Never place two high-chroma complements at equal area side by side (vibrates); one of them should be ≤ 1/3 the area.

### 3.4 Shadow and AO tinting

Engine shadows only darken; the toy look needs **colored** shadows. The engine's toy lighting model (TSL, see §5)
applies this per pixel, in linear space, after summing all lights:

```
// s = how much this pixel is out of the key light: 0 = fully lit, 1 = fully shaded (form shadow OR cast shadow)
s        = 1 - keyShadow * keyDiffuse              // keyShadow from the shadow map, keyDiffuse = wrapped N·L (0..1)
tint     = linear(shadowTint) / max3(linear(shadowTint))   // hue only: brightest channel = 1
color    = color * mix(vec3(1), tint, shadowStrength * s)
litRef   = albedo * (ambient + hemisphere + keyColor * keyIntensity)   // same pixel, fully lit
color    = max(color, litRef * minShadowBrightness)   // per channel: shadows never drop below this
```

Because the tint is normalized, `shadowTint` only sets the **hue and chroma** of shadows; how dark they get is set by
`shadowStrength` and floored by `minShadowBrightness`. Worked example with the default `#5A5B9E`: normalized tint ≈
(0.30, 0.31, 1.00), so a fully shaded pixel keeps 100 % of its blue and ~69 % of red and green — a cool, colored shadow
at ~70 % of the lit brightness. AO uses the same formula with `aoTint`, `aoStrength` and `s = 1 - ao`.

| Parameter             | Default   | Range                  |
| --------------------- | --------- | ---------------------- |
| `shadowTint`          | `#5A5B9E` | hue 250–305°, C ≥ 0.08 |
| `shadowStrength`      | 0.45      | 0.30–0.65              |
| `minShadowBrightness` | 0.55      | 0.45–0.70              |
| `aoTint`              | `#6B5A8E` | hue 270–305°           |
| `aoStrength`          | 0.55      | 0.30–0.80              |

### 3.5 Gameplay readability and color-vision safety

About 1 in 12 men and 1 in 200 women have a color-vision deficiency (mostly red–green). Toy palettes are full of
reds next to greens, so readability must **never depend on hue alone**.

| Rule                       | Value                                                                                                                                                                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lightness contrast         | Player, NPCs, collectibles, hazards and interactive objects differ by **ΔL ≥ 0.15** (OKLCH) from the background directly behind them — either with their dominant body color or with a mandatory outline/contact-shadow ring (§7).    |
| Gameplay pairs             | `hero-primary` vs `hazard` ΔL ≥ 0.15; `hazard` vs `collectible` ΔL ≥ 0.25; hero vs collectible ΔL ≥ 0.12.                                                                                                                             |
| Redundant coding           | Every gameplay-critical category has a **shape** and a **motion/sound** signature besides color: collectibles are round/star-shaped, spin and sparkle; hazards are spiky, striped (`hazard` + light `hazard-stripe` bands) and pulse. |
| Reserved slots             | `hero-primary`, `collectible`, `hazard`, `hazard-stripe` never appear in background layers, decor or particles that are not gameplay feedback.                                                                                        |
| Transformation events      | Palette overrides must keep the gameplay pairs above valid; check the target palette, not only the source.                                                                                                                            |
| Verification               | Check pairs in OKLCH plus a deuteranopia/protanopia simulation (Machado 2009 matrices, severity 1.0): simulated OKLab ΔE ≥ 0.10 between gameplay pairs.                                                                               |
| Color-assist option        | A settings toggle pushes a built-in `colorAssist` style layer: outlines on all gameplay targets at 2 px, hazard stripes at double contrast, collectibles get an ink outline. Never a full-screen color filter.                        |
| Flashes (photosensitivity) | Full-screen flashes ≤ 40 % opacity, ≤ 3 per second, never saturated red; a "reduce flashing" setting replaces them with a ring wipe.                                                                                                  |
| Motion comfort             | Screen shake ≤ 0.15 m amplitude and ≤ 300 ms; a setting scales shake and camera roll to 0. Respect `prefers-reduced-motion` (§11.2).                                                                                                  |

The preset files list the verified ΔL values for their palettes ([diorama.md](diorama.md#readability-check),
[storybook.md](storybook.md#readability-check)).

## 4. Lighting rig

Soft, warm "daylight in a room". All values target three.js `WebGPURenderer` with physically based light
intensities, `NeutralToneMapping`, exposure 1.0. Presets override.

| Light                | three.js type / technique                | Color                           | Intensity | Direction / notes                                                    |
| -------------------- | ---------------------------------------- | ------------------------------- | --------- | -------------------------------------------------------------------- |
| Key (sun/lamp)       | `DirectionalLight`, casts shadows        | `#FFF0D9`                       | 2.2       | `elevationDeg` 50 (35–65), `azimuthDeg` 35 (20–50): upper-left-front |
| Fill (sky/bounce)    | `HemisphereLight`                        | sky `#CFE4FF`, ground `#E9D3B4` | 1.0       | Ground color = warm bounce from floor                                |
| Rim                  | Shader fresnel term (not a light)        | `#FFFFFF` tinted toward sky     | 0.35      | See [§7](#7-outlines-and-rim)                                        |
| Ambient floor        | `AmbientLight` (or constant in material) | `#F2E8FF`                       | 0.15      | Prevents any surface from going below the minimum brightness         |
| Local lights (lamps) | `PointLight`, no shadows by default      | `#FFD9A0`                       | 3–8       | `distance` 4–8 m, `decay` 2; max 4 visible on medium quality         |

**Light direction convention** (used by every `LightingStyle`): `elevationDeg` is the angle of the direction _toward_
the light above the horizontal plane. `azimuthDeg` is measured on the horizontal plane from the camera's **backward**
direction (from the camera target toward the camera); positive values rotate toward the camera's **left**, 180° means
the light is behind the scene. So `azimuthDeg` 35 / `elevationDeg` 50 lights the scene from the upper left, slightly
from the viewer's side, and shadows fall down-right and away from the viewer. Directions are camera-relative so the
look survives camera yaw changes; a world-locked sun is an opt-in (`lighting.key.space = "world"`).

### 4.1 Environment light, haze and shafts (M21)

Light has depth: glossy and satin surfaces reflect a soft sky, distance fades into haze, and light
you can see falls through openings. Nothing is lit by a flat ambient colour alone
([look-targets.md](look-targets.md#what-makes-a-scene-read-as-finished)).

| Element           | Technique                                                                                                     | Defaults (Diorama / Storybook default Mood)                         |
| ----------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Environment light | Procedural cube map of the resolved sky, prefiltered on light changes; L2 spherical-harmonics probe per Frame | `lighting.environment` intensity 0.8 / 0.7, reflection 0.6 / 0.5    |
| Diffuse           | Hemisphere light mixed toward the probe by `intensity` (0 = hemisphere only, the M03 look)                    | —                                                                   |
| Reflection        | Each family's glossy term samples the map at its roughness, × `reflection` × `specularWeight`                 | `low`: one fixed roughness level of a 64 px map                     |
| Haze in the sky   | `fog.skyAmount` mixes the fog colour into the sky toward the horizon                                          | 0.25 / 0                                                            |
| Light shafts      | God rays (screen-space radial blur toward the sun) on `high`/`ultra`; additive Shaft Cards on `low`/`medium`  | `shafts` strength 0.3 / 0, colour `#FFF2D0`, decay 0.95, length 0.5 |
| Motes             | Drifting specks inside shafts; still (not hidden) under reduced motion                                        | `shafts.motes` 0.2 / 0                                              |

**Lighting Moods.** Key, back light, hemisphere, sky, fog and haze, shafts, grade and bloom come in
named, static sets per Style Preset (Style Preset v3, `moods`), picked by a Level or a Style Zone
and blended value by value like every other style section
([ADR 0125](../adr/0125-lighting-moods-expand-before-blending.md)). A Mood changes the light, never
the palette's object colours, materials, shapes or camera. Shipped Moods and their numbers:
[diorama.md](diorama.md#lighting-moods-m21-sty-14) and
[storybook.md](storybook.md#lighting-moods-m21-sty-14). There is no animated day cycle; a time of
day is a Mood.

### 4.2 Shadows

Shadow settings:

| Parameter             | Default                                                                                                   | Notes                                                                        |
| --------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Shadow type           | PCF (`PCFShadowMap`) with `light.shadow.radius` = penumbra radius below                                   | PCSS (contact-hardening) on `ultra`, light size 0.5 × the softness in texels |
| Map size              | 2048 (high, ultra), 1024 (medium), none (low)                                                             | Low uses blob shadows only                                                   |
| Cascades (M21)        | 2 for the follow, orbit and free rigs and every Open World camera on `medium`+, split λ 0.6 over 80 m     | Three-quarter and side-scroller rigs keep one fitted map                     |
| Shadow camera extent  | fit to visible area + 4 m                                                                                 | Follows the camera, snapped to texel size to avoid shimmer                   |
| `bias` / `normalBias` | −0.0002 / 0.6 texel world size (M21, `normalBias` first)                                                  | Tuned for bevelled geometry                                                  |
| Penumbra softness     | radius 3 texels (≈ 4–8 cm)                                                                                | Shadows are soft but readable, never razor sharp                             |
| Contact (blob) shadow | shaped blob (disc, capsule or oval by footprint) tinted `shadowTint`, opacity 0.35, radius 0.6× footprint | Always on, even when real shadows are off; squashes with the body            |
| Contact AO (M21)      | soft dark patch at the base of static props, radius 1.2 × footprint                                       | All Qualities; screen-space contact shadows on `ultra` only                  |

## 5. Material families

All materials are **dielectric** (`metalness = 0`) unless a recipe explicitly asks for painted metal (max 0.3).

Implementation (one code path for both presets and every Quality Preset): every family renders through one **toy
uber-material** (`ToyMaterial`, a `MeshStandardNodeMaterial` with the engine's custom **toy lighting model**, a TSL
`LightingModel` subclass) plus the shadow-tint (§3.4), gradient (§6) and rim (§7) nodes. Sheen, clearcoat, toon
bands, toon specular, wrap and rim are **terms of the toy lighting model driven by uniforms**, not physical-material
features, so a Preset Blend or a palette swap never rebuilds a material
([ADR 0034](../adr/0034-one-toy-uber-material.md)); on `low` the lite class drops the sheen and clearcoat terms
and keeps micro detail albedo-only. The lighting model computes the diffuse term in two ways and blends them with a
uniform `toonMix` (0 = soft, 1 = toon), which is how presets mix and how `shading.mode` crossfades during a blend:

```
wrapped = saturate((N·L + wrap) / (1 + wrap))                 // half-Lambert wrap fakes subsurface softness
soft    = wrapped
toon    = band ramp of wrapped (thresholds/values/softness from the preset, smoothstep between bands)
diffuse = mix(soft, toon, toonMix)
```

Do not use `MeshToonNodeMaterial` (its gradient-map ramp cannot crossfade or carry sheen/clearcoat) or
`MeshPhysicalNodeMaterial` (turning sheen, clearcoat or transmission on or off rebuilds the material).

| Family id       | Look                                  | Roughness | Metal | Sheen (color, roughness)          | Clearcoat (amount, roughness) | Wrap (SSS fake)                      | Toon bands* | Micro detail recipe       |
| --------------- | ------------------------------------- | --------- | ----- | --------------------------------- | ----------------------------- | ------------------------------------ | ----------- | ------------------------- |
| `vinyl`         | Painted vinyl/plastic figure, satin   | 0.35–0.50 | 0     | 0.2, base lightened, 0.5          | 0.25, 0.30                    | 0.25                                 | 3           | none or faint speckle     |
| `glossyPlastic` | Toy blocks, glossy accents            | 0.20–0.30 | 0     | —                                 | 0.60, 0.15                    | 0.10                                 | 3 + spec    | none                      |
| `clay`          | Soft matte clay / play dough          | 0.75–0.90 | 0     | 0.15, base, 0.8                   | —                             | 0.40                                 | 2–3         | fingerprint bumps         |
| `felt`          | Flocked felt, foam grass, fabric pads | 0.90–1.00 | 0     | 0.6–0.9, base lightened 30 %, 0.6 | —                             | 0.35                                 | 2–3         | fuzz noise + fiber flecks |
| `wood`          | Lacquered/painted wooden toy          | 0.40–0.60 | 0     | —                                 | 0.35, 0.25                    | 0.10                                 | 3           | soft wide grain           |
| `ceramic`       | Glazed pottery, tiles, roof shingles  | 0.15–0.30 | 0     | —                                 | 0.80, 0.10                    | 0.05                                 | 3 + spec    | glaze pooling, speckle    |
| `fabric`        | Cloth, knit, quilted surfaces         | 0.85–0.95 | 0     | 0.4, base lightened 20 %, 0.5     | —                             | 0.30                                 | 2–3         | weave/knit pattern        |
| `paper`         | Paper, cardboard, paper-craft cutouts | 0.85–0.95 | 0     | —                                 | —                             | 0.20                                 | 2           | paper fiber, edge fray    |
| `gelWater`      | Glossy jelly-like water               | 0.05–0.12 | 0     | —                                 | 1.0, 0.05                     | — (transmission 0.25–0.45, IOR 1.33) | 3 + spec    | foam rim, soft caustics   |
| `collectible`   | Coins, gems, stars — shiny candy      | 0.10–0.20 | 0–0.3 | —                                 | 1.0, 0.05                     | 0.05                                 | 3 + spec    | sparkle glints            |
| `emissive`      | Lamps, magic, glowing fruit           | 0.50      | 0     | —                                 | —                             | —                                    | flat        | soft pulse 1.5–3 s        |
| `paintedMetal`  | Painted tin toy, enamel paint         | 0.45      | 0.3   | —                                 | 0.30, 0.30                    | 0.10                                 | 3 + spec    | brush strokes             |
| `glassMarble`   | Glass marble, clear candy             | 0.08      | 0     | —                                 | 1.0, 0.05                     | 0.05                                 | 3 + spec    | sparkle glints            |

\* Toon bands apply only when `toonMix` > 0 (Storybook uses 1); M03 draws 3 bands for every family (a per-family
band count is deferred). "+ spec" adds a toon specular blob (threshold 0.92, softness 0.03); in data it is the
family's `specularWeight` (1 for the "+ spec" families, 0.3 for `vinyl` since M21 so that environment reflections
keep the hero readable, 0 otherwise). Each family's micro detail is one
fixed Detail Recipe; the Style Preset tunes only its scale and strength. `gelWater` transmission and `glassMarble`
refraction are not drawn in M03 (water arrives in M13). The exact numbers per preset live in
`packages/style/presets/*.style.json`.

### 5.1 Micro-detail recipes (procedural, TSL)

All micro detail is **subtle**: it should be invisible at normal play distance in the squint test and only add "touchable"
quality up close. Amplitudes below are for normal perturbation strength (0–1) and albedo variation (± OKLab L).

| Recipe            | Technique                                                                               | Scale (world)  | Strength                       |
| ----------------- | --------------------------------------------------------------------------------------- | -------------- | ------------------------------ |
| Speckle           | Cellular noise thresholded at 0.92 → tiny darker/lighter dots                           | 3–8 mm dots    | albedo ±0.03 L                 |
| Fingerprint bumps | Low-frequency simplex (2 octaves) on normals                                            | 2–5 cm         | normal 0.08                    |
| Fuzz              | High-frequency value noise on normals + sheen; fiber flecks = sparse lighter streaks    | 1–3 mm         | normal 0.15, albedo ±0.04 L    |
| Soft wood grain   | Stretched simplex along grain axis (aspect 1:8), banded with smoothstep                 | 1.5–4 cm bands | albedo ±0.05 L, normal 0.04    |
| Glaze pooling     | Darken + saturate in concave areas (AO/curvature) and toward the bottom                 | per object     | albedo −0.06 L, +0.02 C        |
| Weave / knit      | Tiled procedural pattern (sine cross-hatch or V-knit)                                   | 4–10 mm cell   | normal 0.12, albedo ±0.03 L    |
| Paper fiber       | Fine anisotropic noise + slightly lighter, irregular edge band (edge fray, 2–4 mm wide) | 0.5–2 mm       | albedo ±0.02 L                 |
| Sparkle glints    | Hash per cell → rare bright points that twinkle with view angle and time                | 1–2 cm cells   | emissive 0.5–1.5, 2 % of cells |

### 5.2 Paper-craft cutouts (secondary renderable)

The world is primarily 3D models. Paper-craft cutouts — flat cards with a visible edge thickness — are a first-class
but **secondary** renderable for props, far background layers (Storybook L4–L5), critters' wings and some VFX
(confetti). There is **no pixel-art sprite pipeline**: cutouts are smooth painted shapes, never low-resolution pixels.

| Property       | Default                                                                                                      | Range            |
| -------------- | ------------------------------------------------------------------------------------------------------------ | ---------------- |
| Shape          | Alpha-masked texture (`alphaMode: MASK`, cutoff 0.5) or a vector outline triangulated into a flat mesh       | —                |
| Edge thickness | Extruded side wall: 3 cm for cards ≤ 3 m tall; 1 % of height for big background cards (40 m hill → 0.4 m)    | 2–5 cm / 0.5–2 % |
| Edge color     | Paper core: front color with L +0.10 and C × 0.5 (looks like the cut cardboard edge), `paper` family         | —                |
| Outline        | Colored outline 1 px at 1080p, color = front color L × 0.55, hue → ink hue; never black                      | 0–2 px           |
| Shading        | `paper` family, `toonMix` follows the preset, wrap 0.20; receives shadows, casts soft shadows when near      | —                |
| Surface        | Paper-fiber micro detail (§5.1); optional painted pattern (stripes, dots) at ±0.06 L                         | —                |
| Idle wobble    | Rotation ±1° around the base, period 4 s (3–6 s), random phase; hinge at the bottom edge                     | 0–3°             |
| Placement      | Cards face the camera's look direction ±10°; never billboard-rotate every frame (the edge must stay visible) | —                |
| Pop-in         | Fold up from the base: rotate 90° → 0° around the bottom edge in 300 ms `easeOutBack`                        | —                |

## 6. Surface gradients and micro detail

Hand-painted look = every large surface has a gentle vertical gradient and soft occlusion.

| Effect                   | Rule                                                                                                                                  | Default                           |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| Vertical gradient        | Multiply albedo along object-local height (bounding box): top lighter, bottom darker (OKLab L)                                        | top +0.06, bottom −0.10           |
| Gradient hue shift       | Bottom shifts toward shadow tint hue                                                                                                  | 8° toward 270°                    |
| Ground-contact darkening | Extra darkening within 0.15 m of the ground plane                                                                                     | −0.08 L                           |
| Mesh Detail AO (M21)     | Generated meshes carry hemisphere AO per vertex (voxel ray march, all parts at once); cavities darken × `shadows.aoStrength`, floored | replaces the M11 vertex AO        |
| Screen-space AO          | GTAO tinted with `aoTint` (see [§8](#8-post-processing))                                                                              | radius 0.6 m                      |
| Painted edge highlight   | Convex edges (Mesh Detail curvature) slightly lighter, like dry-brushed paint                                                         | +0.04 L (`shading.edgeHighlight`) |
| Edge wear (M21)          | Convex edges × seeded noise get a lighter, less glossy band per family                                                                | `materials[family].wear` 0–0.5    |

Detail comes at two scales on every large surface. The **pattern scale** is a tileable Texture
Bake per Material Family (stitching, grain, ripples, layer lines, glaze, painted strokes, speckle,
lumps; `materials[family].bake`), baked on the GPU at load and sampled triplanar in metres. The
**micro scale** is the family's Detail Recipe (§5.1). Both stay subtle: the squint test at play
distance sees only the gradient and the shading. Recipes and numbers:
[procedural-art.md](../procedural-art.md#texture-bakes).

## 7. Outlines and rim

| Technique             | When                                                                                 | Parameters                                                                                                                                                                                                                        |
| --------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rim / fresnel         | Always on for characters and interactive objects; optional on environment            | `rim = pow(1 - N·V, power) * intensity * mask`; power 3.0 (2–5); intensity 0.35 (0–0.9); color sky-tinted white; `mask` = `smoothstep(-0.2, 0.4, N·L)` so the rim lives mostly on the lit side                                    |
| Inverted-hull outline | Targets listed in `outline.targets` (characters, interactive, collectibles, hazards) | Width in screen space 1.5 px at 1080p (1–3 px), never below 1 px; color = base color with L × 0.45 (`darken`), C × 1.1 (`chroma`), hue pulled toward 280° (`hueDeg`) by `huePull` 0.5, L ≥ 0.22; never `#000000`; opacity 0.6–1.0 |
| Post edge detect      | Optional environment ink lines on `high` only (off in both shipped presets)          | Depth + normal Sobel, threshold depth 0.02 m / normal 0.4, line color = ink at 30 % opacity                                                                                                                                       |

Rules: outlines are **colored and soft**, never pure black comic lines. Rim separates characters from the
background; when in doubt, raise rim intensity before enabling outlines on characters. Exception: when a gameplay
object fails the ΔL ≥ 0.15 test of §3.5 with its body color, its outline is **mandatory** (an outline at L × 0.45 is
the cheapest reliable value contrast). Inverted-hull width is computed in clip space so it stays constant in pixels:
`position_clip.xy += normalize(normal_clip.xy) * (widthPx * 2 / viewportSizePx.xy) * position_clip.w`, with `widthPx`
already scaled from the 1080 px reference to the real viewport height and floored at 1 px. Hulls are used on every
Quality Preset (`low` keeps them for the player, collectibles and hazards only), so outlines never change with
quality ([ADR 0036](../adr/0036-outline-methods.md)).

## 8. Post-processing

Implemented as one three.js WebGPU post-processing graph per Quality Preset, built from TSL pass nodes (a scene pass
with MRT outputs color, depth, normal, emissive and the shadow floor, followed by the effect nodes below). Order
matters. Effects a Quality Preset drops are absent from its graph; effects a Style Preset turns off stay in the graph
at weight 0, so a style blend never rebuilds it ([ADR 0035](../adr/0035-quality-presets-are-the-only-rebuild-trigger.md)).

| #  | Effect                | Purpose                                | Default parameters                                                                                              | Notes                                                                                                                                                                   |
| -- | --------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0  | Anti-aliasing         | Clean edges                            | MSAA 4× on the scene pass when supported                                                                        | Rounded silhouettes depend on good AA                                                                                                                                   |
| 1  | Ambient occlusion     | Soft contact darkening                 | GTAO, radius 0.6 m, intensity 0.6, tinted `aoTint`, half resolution (full on `ultra`)                           | Off on low quality (Mesh Detail AO + blob shadows remain)                                                                                                               |
| 1b | Contact shadows (M21) | Thin contacts the shadow map misses    | 16-step depth ray march toward the key light over 0.4 m, floored like every shadow                              | `ultra` only                                                                                                                                                            |
| 2b | God rays (M21)        | Light you can see                      | Sky/sun mask radially blurred toward the sun in 32 samples, × `shafts.strength`, tinted `shafts.color`          | `high` (half resolution) and `ultra` (full); after the edge ink, before depth of field. `low`/`medium` draw Shaft Cards instead                                         |
| 2  | Depth of field        | Miniature feel                         | Preset-specific: Diorama `tiltShift`, Storybook `stage` (blurred foreground + background, sharp gameplay plane) | Before bloom so blurred highlights do not double-bloom                                                                                                                  |
| 3  | Bloom                 | Glow on sparkles, highlights, emissive | threshold 0.9 (linear), strength 0.2, radius 0.5                                                                | Reads the emissive channel only (emissive surfaces, glints, emissive particles)                                                                                         |
| 4  | Tone mapping          | HDR → display                          | `NeutralToneMapping`, exposure 1.0                                                                              |                                                                                                                                                                         |
| 5  | FXAA / SMAA           | Fallback AA                            | FXAA on `low`; SMAA (M21) wherever a higher Quality cannot multisample the scene pass (`medium` on WebGL2)      | Runs on the tone-mapped, sRGB-encoded image, before grading. No temporal AA: it ghosts on hull outlines ([ADR 0129](../adr/0129-ultra-quality-and-smaa-without-taa.md)) |
| 6  | Color grade           | Unify palette                          | saturation 1.05, contrast 1.02, lift `#F4EEFF` at 3 % (shadows never black), gain warm `#FFF6E8` at 4 %         | Temperature, lift and gain in linear; saturation and contrast in OKLab; then an L floor of 0.22 after grain. 32³ LUT per preset/biome deferred (M13)                    |
| 7  | Vignette              | Focus + "looking into a box"           | intensity 0.2, smoothness 0.5, color = ink (not black)                                                          | Preset-specific                                                                                                                                                         |
| 8  | Film grain            | Tactile softness                       | amount 0.02 (0–0.04), luminance-only, updated at 24 fps                                                         | Off in Storybook                                                                                                                                                        |

UI is never part of this graph: it is HTML/CSS layered above the canvas (§11), so post effects never blur or tint it.

## 9. Animation

Snappy and bouncy. Everything follows the classic principles with these numbers (60 fps).

### 9.1 Timing

| Action                 | Anticipation        | Main action           | Overshoot / settle               | Notes                              |
| ---------------------- | ------------------- | --------------------- | -------------------------------- | ---------------------------------- |
| UI button press        | —                   | 60 ms to scale 0.94   | spring back, 180 ms              | Same feel in game and UI           |
| Prop pop-in (spawn)    | 0 → 0.0 scale       | 220 ms to 1.12        | 140 ms settle to 1.0             | `easeOutBack` (s = 1.70158)        |
| Prop pop-out (despawn) | 80 ms swell to 1.08 | 160 ms to 0           | —                                | `easeInBack`                       |
| Character jump         | 50–80 ms crouch     | takeoff stretch       | land squash 50 ms, settle 180 ms | Preset scales magnitudes           |
| Door / chest open      | 100 ms slight close | 250 ms open           | 2 wobbles, 300 ms                | Damped spring                      |
| Pickup collect         | —                   | 150 ms up + scale 1.3 | 120 ms shrink to 0 toward HUD    | Spawn sparkle burst                |
| Hit / damage reaction  | —                   | 40 ms squash 0.8      | 3 jitters over 200 ms            | Flash 1 frame toward white at 60 % |

### 9.2 Easing and springs

| Name            | Use                           | Definition                                                   |
| --------------- | ----------------------------- | ------------------------------------------------------------ |
| `easeOutBack`   | pop-ins, UI appear            | overshoot constant s = 1.70158 (range 1.2–2.5)               |
| `easeInBack`    | pop-outs                      | s = 1.70158                                                  |
| `easeOutQuint`  | camera moves, panels sliding  | `1 - (1 - t)^5`                                              |
| `easeInOutSine` | idle breathing, sway, bobbing | `-(cos(πt) - 1) / 2`                                         |
| Spring "bouncy" | squash recovery, wobble       | stiffness 400, damping 18, mass 1 (≈ 2 visible oscillations) |
| Spring "snappy" | UI, quick settles             | stiffness 600, damping 32, mass 1 (≈ 1 small overshoot)      |
| Spring "soft"   | camera follow, floaty objects | stiffness 120, damping 20, mass 1 (no overshoot)             |

Never use linear easing for visible motion except constant rotation (spinning coins).

### 9.3 Squash & stretch

Volume-preserving: scale along the motion axis `s`, perpendicular axes `1 / sqrt(s)`. Pivot at the contact point
(feet for landings, center for mid-air). Clamp `s` to 0.6–1.4 (Storybook) or 0.8–1.2 (Diorama).

### 9.4 Idle life

| Motion    | Period               | Amplitude                 | Applied to                          |
| --------- | -------------------- | ------------------------- | ----------------------------------- |
| Breathing | 2.5–4.0 s            | scale Y +2–3 %, XZ −1 %   | Characters, creatures, puffy plants |
| Sway      | 3–6 s                | rotation 2–5° around base | Trees, flowers, grass tufts, signs  |
| Bob       | 1.2–2.5 s            | 3–8 cm vertical           | Floating items, boats, collectibles |
| Blink     | every 2–6 s (random) | 120 ms closed             | Anything with eyes                  |

Randomize phase per entity (hash of entity id) so nothing moves in lockstep — except intentional beat sync
([storybook.md](storybook.md#living-environment)). Secondary motion (ears, antennae, hair tufts, hanging signs) uses
the "bouncy" spring driven by parent acceleration, lag 1–3 frames.

## 10. VFX language

Effects look like **physical craft objects** — felt puffs, paper confetti, plastic stars — not realistic simulations.

| Rule                   | Value / guidance                                                                                                                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chunky and few         | Prefer 5–30 large particles over hundreds of tiny ones. Typical size 0.1–0.5 m.                                                                                                                               |
| Solid shapes           | Particles are small meshes or billboards with solid toon-shaded shapes: spheres, puffs (3–5 merged spheres), 4/5-point stars, hearts, confetti quads, droplets, leaves. Soft alpha only at the very edge.     |
| Scale-driven lifetimes | Particles grow quickly (60–100 ms, `easeOutBack`) and shrink to 0 at end (never fade-only).                                                                                                                   |
| Palette                | Particle colors come from the preset palette accents (slot ids); smoke/dust = the `cream` slot or the ground color, never gray. Only gameplay feedback (pickups, damage) may use the reserved gameplay slots. |
| Fire and magic         | Layered flame-shaped blobs (3 nested teardrops: yellow core `#FFE14D`, orange `#FF9A3C`, coral `#FF7B6B`) that wobble at 3–5 Hz, ±8 % scale; magic = sparkles + soft glow.                                    |
| Water                  | Gel droplets (glossy spheres, `gelWater` without transmission) + foam rings (foam slot) that expand 0.2 → 0.8 m in 300 ms and pop.                                                                            |
| Motion                 | Vertical acceleration (signed, +Y up): solid particles −6 to −9 m/s² (lighter than real); paper/felt confetti −2 to −4 with drag 2–3; smoke/puffs +0.3 to +0.8 (rise). Drag 1.5–3, random spin ±180°/s.       |
| No                     | Realistic smoke volumes, blood, sparks with motion blur, lens dirt, chromatic aberration.                                                                                                                     |

### 10.1 Water

Water surfaces (the `water` Component, REN-17; the camera-following sea of an Open World's
`seaLevel`) read as **tinted gel poured into a toy box**: flat bands of color by depth, a clean
foam line at the shore, slow low waves. No refraction, caustics or planar reflections.

| Parameter     | Default   | Guidance                                                                                                 |
| ------------- | --------- | -------------------------------------------------------------------------------------------------------- |
| Shallow color | `#7fd3d0` | Light aqua (OKLCH L ≈ 0.80, C ≈ 0.08): the first band, where the ground shows through.                   |
| Deep color    | `#2f7fa3` | Saturated teal-blue (L ≈ 0.55): the last band. Bands in between step evenly in OKLab between the two.    |
| Foam color    | `#f4fbff` | Near-white with a cool tint; never pure white, so the outline-free foam still sits below highlights.     |
| Depth bands   | 3 (1–6)   | Hard steps, no gradient inside a band: 2–4 for Diorama, 3–6 for Storybook water seen from the side.      |
| Band depth    | 1.5 m     | Water depth per band (scene depth behind the surface).                                                   |
| Foam width    | 0.5 m     | Foam where the water is shallower than this; animated lines, not noise speckle.                          |
| Wave height   | 0.08 m    | Gentle vertex waves (≤ 0.2 m for toy scale); periodic on the 1024 m tile so a Recenter never moves them. |
| Wave length   | 6 m       | 4–12 m; shorter reads as choppy and breaks the calm toy look.                                            |
| Wave speed    | 0.6 m/s   | Slow; water is idle life, not an effect.                                                                 |
| Reflections   | `auto`    | A sky-color Fresnel rim on `high` only; `off` keeps the flat bands.                                      |

Water is drawn after opaque geometry, casts no shadow and gets the toon rim of §7. Water VFX
(droplets, foam rings) follow the table above.

### 10.2 Level of detail

Distant toys get simpler, never blurrier or noisier: a LOD keeps the silhouette and the palette and
drops only segments, bevel rings and decoration.

- **Imported meshes** may ship `<name>_LOD1` and `<name>_LOD2` nodes beside `<name>`: LOD1 roughly
  half the triangles with the same silhouette and bevels on outer edges only; LOD2 a blocky version
  that keeps the main shape and colors. They switch at 25 % and 10 % of the viewport height (10 %
  hysteresis, scaled by the Quality Preset's draw distance).
- **Generated meshes** honour `context.lod`: plants and rocks use fewer segments and subdivisions,
  dressed terrain every 4th sample at `lod = 2`.
- **Open World Chunks** two or more Chunks from the ring centre use `lod = 1` and half the decor
  density; low-detail Chunks draw only their terrain (one static draw), so the horizon stays a
  calm, readable landscape rather than a field of tiny props.
- **Impostors** (M21): generated trees, bushes and rocks whose Recipe sets `impostor: true` turn
  into cards with a baked 8 × 8 hemi-octahedral image beyond 20 / 28 / 35 / 50 m (`low` to
  `ultra`, × the draw distance scale), cross-faded over 4 m with a screen-door dither: no
  transparency, no pop. The baked image carries the current Mood's shading and re-bakes when the
  key light turns by more than 15°.
- **Grass** (M21): Grass Field blades within 18 / 28 / 40 / 55 m, grass cards out to twice that
  with a dithered fade; lower Qualities thin the blades, they never remove the field.
- **Toy Figures** (M21) generate at the Quality's detail (0–3) within 1 500 / 2 500 / 4 000 / 6 000
  triangles per figure; proportions, parts and the face stay the same at every detail.

### 10.3 Ground cover (M21)

Bare ground reads as unfinished. Lawns and meadows get a **Grass Field**: short blades (0.18 m by
default) in the ground's Palette Slot, tips lighter and roots toward `aoTint`, with per-blade
lightness noise, swaying with the shared wind and bending away from Characters (a Grass Bender
pushes tips by `strength × (1 − d / radius)²`, at most 70 % of the blade height). Density is painted
per 0.5 m cell, so paths, clearings and borders stay readable; a soft density edge reads better
than a hard one. Numbers and painting: [procedural-art.md](../procedural-art.md#grass-fields).

## 11. UI (HTML/CSS)

All UI is HTML/CSS in the overlay layer (`@toyart/ui`), never rendered into the canvas. It should feel like
**chunky toy buttons and cardboard/felt panels**: rounded, thick, tactile and pressable. The engine's own tools
(editor, Dev Tools, Tool Dock) use the dense, neutral **Studio Theme** instead; both read the same Design Tokens.
How to use the tokens, fonts, icons, motion and focus rules in code: [ui-design.md](../ui-design.md).

### 11.1 Tokens (CSS custom properties written by the style system)

Since M22 the tokens have three tiers (ADR 0137): **primitives** (`--toy-p-*`) written by a theme source (the
Style Preset's `ui` section for Player UI, the Studio Theme for tools), **semantic** tokens (the names below) defined
over them, and **component** tokens (`--toy-button-bg`, `--toy-panel-bg`, `--toy-hud-plate-bg`, …) defined over the
semantic ones. UI CSS reads semantic and component tokens only, never a literal colour.

| Token                                                 | Default                                                                     | Notes                                                                                                                    |
| ----------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `--toy-radius-s/m/l`                                  | 10px / 16px / 24px                                                          | Pills (`999px`) for buttons with icons                                                                                   |
| `--toy-border-width`                                  | 3px                                                                         | Border color = surface color with L −0.25                                                                                |
| `--toy-depth`                                         | 4px                                                                         | "Toy depth": `box-shadow: 0 var(--toy-depth) 0 var(--toy-button-depth)`                                                  |
| `--toy-shadow-soft`                                   | `0 8px 20px rgb(59 53 82 / 0.18)`                                           | Soft drop shadow tinted with ink, never black                                                                            |
| `--toy-font-display`                                  | `"Nunito", "Nunito Fallback", system-ui, sans-serif`                        | Headlines, buttons, numbers; weight 800                                                                                  |
| `--toy-font-body`                                     | `"Nunito", "Nunito Fallback", system-ui, sans-serif`                        | Body text, descriptions; weights 400 / 700                                                                               |
| `--toy-font-readable`                                 | `"Atkinson Hyperlegible Next", "Atkinson Hyperlegible Next Fallback", …`    | Accessibility option (settings toggle)                                                                                   |
| `--toy-font-ui` / `--toy-font-mono`                   | Inter / JetBrains Mono stacks                                               | Studio Theme text and numbers (tools only)                                                                               |
| `--toy-text-xs` … `--toy-text-xxl`                    | 14 / 16 / 18 / 22 / 28 / 40px × `--toy-text-scale`                          | Type scale, never below `--toy-text-min`                                                                                 |
| `--toy-text-min`                                      | `max(16px, 1rem)`; `max(18px, 1.125rem)` on coarse pointers                 | Never below this for readable text; root-relative so the browser font size applies; +2px with the readable font          |
| `--toy-space-1` … `--toy-space-8`                     | 4 / 8 / 12 / 16 / 20 / 24 / 32 / 40px                                       | The 4px spacing grid                                                                                                     |
| `--toy-motion-fast/base/slow`                         | 120 / 220 / 360ms (0ms with reduced motion)                                 | Durations of §11.2; easings `--toy-ease-out-back`, `--toy-ease-snappy`                                                   |
| `--toy-touch-min`                                     | 48px                                                                        | Minimum touch target                                                                                                     |
| `--toy-color-*`                                       | from the preset's `ui.colors`                                               | `panel`, `border`, `primary`, `on-primary`, `secondary`, `on-secondary`, `success`, `warning`, `danger`, `text`, `focus` |
| `--toy-color-<key>-depth`                             | derived for `panel`, `primary`, `secondary`, `success`, `warning`, `danger` | OKLCH lightness −0.12, hue kept, chroma reduced into sRGB; decorative (depth shadows), exempt from contrast rules        |
| `--toy-color-on-danger`, `-on-success`, `-on-warning` | derived                                                                     | Label colour on that fill: whichever of `text` and `panel` contrasts more (ties: `text`)                                 |
| `--toy-color-surface-raised` / `-surface-sunken`      | panel, OKLCH L +0.03 / −0.05                                                | Cards and rows above a panel / fields and wells inside it                                                                |
| `--toy-color-text-muted`                              | text mixed toward panel in OKLab                                            | Secondary text, raised until it keeps 4.5:1 on the panel                                                                 |
| `--toy-color-plate` / `-on-plate`                     | ink at 72 % / panel                                                         | Plates behind HUD text over the 3D view                                                                                  |
| `--toy-color-backdrop`                                | ink at 55 %                                                                 | The dim behind modal Screens                                                                                             |
| `--toy-safe-top/right/bottom/left`                    | `env(safe-area-inset-*, 0px)`                                               | Safe Area insets; the HUD, modal and toast layers pad by `max(var(--toy-gutter), var(--toy-safe-*))`                     |
| `--toy-gutter`                                        | 12px (8px below 400 CSS px width)                                           | Minimum distance between Overlay Slots and the viewport edge                                                             |

Contrast rules (WCAG 2.2, checked for every preset, high contrast and both Studio variants by
`token_contrast_test.ts`): body text ≥ 4.5:1 against its panel; button labels are **bold and ≥ 20px** in the display
font (`font-size: max(20px, 1.25rem)`), so they are "large text" and need ≥ 3:1 against the button fill; borders,
focus rings and icons that convey state ≥ 3:1 against their surroundings. Label colors on colored buttons come from
`on-primary` / `on-secondary` (usually the ink color, because white on light toy colors fails: white on `#FF7B6B` is
only 2.5:1). HUD text drawn over the 3D view always sits on a plate (`--toy-hud-plate-bg`).

Fonts: the engine ships them (M22, ADR 0138): **Nunito** (display and body) and **Atkinson Hyperlegible Next** (the
readable option) for Players, **Inter** and **JetBrains Mono** for the tools, all under the SIL Open Font License,
vendored as variable WOFF2 files split by script with metric-matched fallbacks, so text does not shift when they
load. Never hot-link a font CDN. Weights: display 800, body 400/700, Studio 400/600. Icons come from one line-icon
sprite on a 24px grid with 2px round strokes (`<toy-icon name>`), coloured with `currentColor`; engine icons are
drawn to the same grid.

### 11.2 Interaction feel

| State   | Visual                                                                                         | Timing               |
| ------- | ---------------------------------------------------------------------------------------------- | -------------------- |
| Hover   | `scale(1.04)`, brightness +4 %                                                                 | 120 ms `easeOutBack` |
| Press   | `translateY(var(--toy-depth))`, toy-depth shadow → 0 (button "pushes in")                      | 60 ms                |
| Release | Back to rest with spring "snappy"                                                              | 180 ms               |
| Appear  | Panels pop from scale 0.9 + 8px down, `easeOutBack`; the title slides in from the left         | 220 ms / 360 ms      |
| Focus   | 3px outline in `--toy-color-focus`, offset 3px; always shown while a keyboard or gamepad leads | instant              |
| Count   | HUD counters count up to the new value and pulse (`scale(1.12)` and back)                      | 400 ms / 220 ms      |

Animate `transform` and `opacity` only (plus the tokens registered with `@property`), and use no `backdrop-filter`
at `low` Quality. Respect reduced motion (the Player's setting, which defaults to following
`prefers-reduced-motion`): replace scale/bounce with 120 ms opacity fades; with reduce flashing, drop the fades that
blink. UI sounds play the Audio Feel roles `uiMove`, `uiConfirm`, `uiBack`, `uiOpen` and `uiClose` (by default the
`uiTick`, `uiClick`, `plasticClick`, `pop` and `whoosh` SFX Presets,
[audio-style.md](audio-style.md#procedural-sfx-families)).

## 12. Do's and don'ts

| Do                                                        | Don't                                                                      |
| --------------------------------------------------------- | -------------------------------------------------------------------------- |
| Round every edge; use chunky, simple masses               | Leave sharp 90° edges or thin wire-like parts                              |
| Use warm key light and cool, colored shadows              | Use pure black shadows, outlines or text                                   |
| Keep metalness 0; get shine from clearcoat and sheen      | Use chrome, brushed metal or realistic metal reflections                   |
| Add subtle gradients and procedural micro detail          | Use photo textures, grime, scratches, rust, decals of real brands          |
| Pick colors from the preset palette; blend in OKLab       | Blend in sRGB or invent off-palette grays                                  |
| Animate with anticipation, overshoot and squash & stretch | Use linear tweens or stiff, mechanical motion                              |
| Make effects from solid craft-like shapes                 | Use realistic smoke, fire, blood or lens effects                           |
| Keep UI in HTML/CSS with rounded, tactile tokens          | Draw UI into the canvas or use thin, sharp, corporate UI                   |
| Describe the look in neutral artistic terms               | Name existing commercial games, franchises or characters as references     |
| Vary scale/tilt slightly on hand-placed props             | Place identical props in perfect rows (unless it is a deliberate toy grid) |
| Use 3D models first; paper-craft cutouts as accents       | Use pixel-art sprites or low-resolution textures                           |
| Separate gameplay objects by lightness, shape and motion  | Rely on red-vs-green (or any hue alone) to tell objects apart              |
