# Preset "Diorama" (top-down / three-quarter adventure)

The player looks at a **tabletop miniature diorama through a camera**: a high camera angle, a narrow field of view from
further away, a strong tilt-shift blur at the top and bottom of the screen, and a soft vignette. The world is pastel
saturated, warm and light, made of flocked felt, puffy foam trees, smooth pebbles, wooden/ceramic toy blocks and glossy
gel water. Characters are chibi vinyl toy figures.

Preset id: `diorama`. All shared rules from [principles.md](principles.md) apply; this file lists only the values.
The shipped values live in [`packages/style/presets/diorama.style.json`](../../packages/style/presets/diorama.style.json),
the source of truth since M03 ([ADR 0039](../adr/0039-style-presets-as-json-assets.md)); this file explains them,
and the preset tests check the JSON against its palette and UI tables. The sandbox Reference Level
`referenceDiorama` shows this preset (review record: [M03](../roadmap/m03-style-system.md#art-style-review)).

## Camera

| Parameter                 | Default                                   | Range           | Notes                                                                           |
| ------------------------- | ----------------------------------------- | --------------- | ------------------------------------------------------------------------------- |
| Projection                | perspective                               | —               |                                                                                 |
| Pitch (down from horizon) | 52°                                       | 45–60°          | Higher pitch = more map-like; lower = more three-quarter                        |
| Yaw                       | 0° (fixed)                                | 0° or 45° steps | Fixed yaw keeps the board readable; rotation only as a scripted event           |
| Vertical FOV              | 22°                                       | 18–30°          | Narrow FOV + distance = miniature, low perspective distortion                   |
| Distance to target        | 28 m                                      | 20–40 m         | Along the view direction                                                        |
| Target point              | player + (0, 0.5 m, 0)                    | —               | Aim at the character's chest, not feet                                          |
| Follow                    | spring "soft" (stiffness 120, damping 20) | —               | Dead zone 1.0 m × 0.6 m around target                                           |
| Look-ahead                | 1.2 m in move direction                   | 0–2.5 m         | Smoothed over 0.4 s                                                             |
| Board snapping            | on for board-based levels                 | —               | When the player crosses into another board, pan to it in 0.5 s (`easeOutQuint`) |
| Near / far planes         | 1 m / 120 m                               | —               | Tight range improves depth precision for DoF and AO                             |

**Visible area math** (use it to size boards and Streaming Rings): visible height perpendicular to the view
`h = 2 · distance · tan(FOV / 2)` = 2 · 28 · tan(11°) ≈ 10.9 m. Ground depth ≈ `h / sin(pitch)` ≈ 13.8 m.
Width at 16:9 ≈ 19.4 m. So one screen shows roughly **20 m × 14 m of ground**.

**Boards:** level-based Diorama games lay the world out as a grid of **boards of 20 m × 14 m** (one screen each, edges
can bleed 1–2 m). Each board feels like a separate diorama: it has one focal landmark, a clear border (hedge, cliff,
fence, water) and exits marked by gaps. Open-world games keep the same camera but follow freely (no snapping); one
64 m chunk ≈ 3 × 4.5 boards.

## Tilt-shift and post FX

Tilt-shift is a **screen-space** vertical blur gradient (predictable and cheap), with an optional depth-aware mode that
keeps the player sharp when they are near the screen edges.

| Parameter              | Default                           | Range              | Notes                                                               |
| ---------------------- | --------------------------------- | ------------------ | ------------------------------------------------------------------- |
| Mode                   | `screen`                          | `screen` / `depth` | `depth`: circle of confusion from distance to focus plane at target |
| Focus center (Y)       | 0.5 of screen height              | 0.35–0.65          | Follows the player's screen Y with lerp rate 4/s, clamped to range  |
| Sharp band half-height | 0.14 of screen height             | 0.08–0.25          | Fully sharp inside the band                                         |
| Falloff                | 0.30 of screen height             | 0.15–0.45          | Distance from band edge to max blur (smoothstep)                    |
| Max blur radius        | 7 px at 1080p                     | 4–12 px            | Scales with viewport height                                         |
| Samples                | 13 (high), 9 (medium), lite (low) | —                  | Two-pass separable gaussian: vertical full radius, horizontal 0.5×  |
| Blur highlight boost   | 1.15                              | 1.0–1.4            | Brightens blurred highlights slightly for a lens-bokeh feel         |

Recipe (TSL post node, runs after AO and before bloom; `uv.y` = 0 at the bottom of the screen):

1. `d = max(abs(uv.y - focusCenter) - bandHalfHeight, 0)` — distance outside the sharp band.
2. `m = smoothstep(0, falloff, d)` — blur amount 0..1. In `depth` mode use
   `m = max(m_screen, saturate(abs(viewDepth - focusDepth) / 6 m))` but force `m = 0` within 1.5 m of the player.
3. `radiusPx = m * maxBlurPx * viewportHeight / 1080`.
4. Blur vertically with `samples` gaussian taps (sigma = radius / 2), then horizontally with half the radius.
5. `color = mix(sharp, blurred * mix(1, highlightBoost, m * step(0.9, luminance(blurred))), m)`.
6. **Lite (low quality):** render the frame once at 1/4 resolution, apply a single 5-tap blur, and mix it with the
   sharp frame by `m` (bilinear upsample). Costs ~0.3 ms on mobile and keeps the signature miniature look; low quality
   must not switch tilt-shift off.

Tuning: the miniature illusion breaks when the sharp band covers more than ~40 % of the screen height
(`bandHalfHeight` > 0.2) or when `maxBlurPx` < 4.

| Effect      | Diorama value                                                                                                                                                                                                                                        |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AO (GTAO)   | radius 0.6 m, intensity 0.65, tint `#6B5A8E`                                                                                                                                                                                                         |
| Bloom       | threshold 0.9, strength 0.22, radius 0.55                                                                                                                                                                                                            |
| Color grade | saturation 1.06, contrast 1.02, lift `#F4EEFF` 3 %, gain `#FFF6E8` 5 %, temperature +4 % warm                                                                                                                                                        |
| Vignette    | intensity 0.28, smoothness 0.55, color `#3B3552`                                                                                                                                                                                                     |
| Film grain  | 0.025, luminance only, 24 fps update                                                                                                                                                                                                                 |
| Outlines    | characters, interactive props, collectibles, hazards: 2 px, opacity 0.8 (player 0.9), colored; environment: off. Mandatory for the player and NPCs (felt grass and coral clothing have equal lightness, see [readability check](#readability-check)) |
| Rim         | power 3.0, intensity 0.35, color `#EAF4FF`                                                                                                                                                                                                           |

## Palette

Pastel-saturated, light, warm. OKLCH chroma mostly 0.06–0.16, lightness 0.62–0.92. The second column is the palette
**slot id** used by recipes, levels and `styleOverride` components.

| Group        | Slot id            | Hex       | Use                                                   |
| ------------ | ------------------ | --------- | ----------------------------------------------------- |
| Neutrals     | `cream`            | `#F6EBD9` | paths, paper, light stone, puffs/smoke                |
|              | `warm-paper`       | `#EFE0C8` | sand, light wood paint, cards                         |
|              | `warm-gray`        | `#B8A99A` | stone walls, pebbles (neutral variant)                |
|              | `ink`              | `#3B3552` | eyes, outline base, text, darkest value               |
| Foliage      | `felt-grass-light` | `#A6D96F` | lit grass, young leaves                               |
|              | `felt-grass`       | `#76C255` | default ground grass                                  |
|              | `grass-shade`      | `#3F8F5A` | grass in shadow, hedges dark side                     |
|              | `canopy-light`     | `#8FD16F` | tree canopy top                                       |
|              | `canopy`           | `#5DB462` | tree canopy mid                                       |
|              | `canopy-dark`      | `#2F7D5C` | canopy underside                                      |
| Earth        | `sand-path`        | `#E8C994` | dirt paths, beaches                                   |
|              | `soil`             | `#C98F5E` | tilled soil, cliff sides                              |
|              | `clay-red`         | `#B5674A` | brick, terracotta pots                                |
|              | `cliff-stone`      | `#CFC2B0` | cliff faces, rock bases                               |
|              | `pebble-blue-gray` | `#A9B4BF` | river pebbles, cool rocks                             |
| Wood         | `light-wood`       | `#E3B07A` | planks, fences                                        |
|              | `wood`             | `#C47F4A` | trunks, furniture                                     |
|              | `dark-wood`        | `#8A5236` | beams, trunk shade                                    |
| Water        | `water-shallow`    | `#7BE6D8` | shore edge                                            |
|              | `water`            | `#2EC4C6` | default water (saturated turquoise)                   |
|              | `water-deep`       | `#1A8FA8` | deep water, pond centers                              |
|              | `foam`             | `#F2FDF9` | foam rims, splashes ("white" slot, L 0.985)           |
| Accents      | `coral`            | `#FF7B6B` | roofs, primary UI, hero accents                       |
|              | `tomato`           | `#E8553F` | mushrooms, important objects                          |
|              | `sunflower`        | `#FFC93C` | flowers, highlights                                   |
|              | `sky-blue`         | `#6CB8F0` | roofs, banners, secondary UI                          |
|              | `lavender`         | `#B49CF0` | flowers, magic                                        |
|              | `bubblegum`        | `#FF9EC4` | flowers, blossoms                                     |
|              | `mint`             | `#8EE6C1` | accents, crystals                                     |
| Gameplay     | `hero-primary`     | `#3E6FD0` | player body/clothing main color (reserved)            |
|              | `hero-accent`      | `#FF7B6B` | player details (coral; never the main color)          |
|              | `collectible`      | `#FFC93C` | coins, gems, keys (reserved; warm gold)               |
|              | `hazard`           | `#4E1A5C` | spikes, danger parts of enemies (reserved; dark plum) |
|              | `hazard-stripe`    | `#F6EBD9` | light bands on hazards                                |
| Light/shadow | `shadow-tint`      | `#5A5B9E` | shadow hue pull, strength 0.45                        |
|              | `ao-tint`          | `#6B5A8E` | AO hue pull                                           |
|              | `sky`              | `#CFE4FF` | hemisphere sky, rim tint, background clear color      |
|              | `horizon`          | `#DCEAF8` | distance haze on far Open World Streaming Rings       |
|              | `bounce`           | `#E9D3B4` | hemisphere ground color                               |

UI colors (`ui.colors`, written as `--toy-color-*` CSS variables):

| Token          | Hex       | Notes                                        |
| -------------- | --------- | -------------------------------------------- |
| `panel`        | `#FFF7EA` | panel fill, toy-depth color `#D7D0C3`        |
| `border`       | `#A27650` | 3px borders, 3.8:1 against the panel         |
| `primary`      | `#FF7B6B` | primary button, toy-depth color `#D55547`    |
| `on-primary`   | `#3B3552` | primary label, 4.6:1                         |
| `secondary`    | `#6CB8F0` | secondary button, toy-depth color `#4692C8`  |
| `on-secondary` | `#3B3552` | secondary label, 5.4:1                       |
| `success`      | `#76C255` | ink label 5.3:1, toy-depth color `#519C2C`   |
| `warning`      | `#FFC93C` | ink label 7.5:1, toy-depth color `#D5A300`   |
| `danger`       | `#E8553F` | panel label 3.4:1, toy-depth color `#BD2A16` |
| `text`         | `#3B3552` | body text, 10.9:1 on the panel               |
| `focus`        | `#3E6FD0` | 3px focus ring                               |

`collectible` and `sunflower` share a hex on purpose, but flowers never spin, bob or sparkle, so the motion signature
still separates them ([principles §3.5](principles.md#35-gameplay-readability-and-color-vision-safety)).

### Readability check

OKLCH lightness of the gameplay colors against the main ground colors (ΔL ≥ 0.15 required):

| Pair                                      | L values           | ΔL          | Result                                                      |
| ----------------------------------------- | ------------------ | ----------- | ----------------------------------------------------------- |
| `hero-primary` vs `felt-grass`            | 0.56 / 0.74        | 0.18        | pass                                                        |
| `hero-primary` vs `sand-path`             | 0.56 / 0.85        | 0.29        | pass                                                        |
| `hero-primary` vs `clay-red` (brick)      | 0.56 / 0.60        | 0.04        | fails by color; the mandatory outline (L ≈ 0.25) carries it |
| `coral` vs `felt-grass`                   | 0.73 / 0.74        | 0.01        | fail: coral may never be a character's main color           |
| `hazard` vs `felt-grass` / `hero-primary` | 0.33 / 0.74 / 0.56 | 0.41 / 0.23 | pass                                                        |
| `collectible` vs `felt-grass` / `hazard`  | 0.86 / 0.74 / 0.33 | 0.12 / 0.53 | grass pair < 0.15: collectibles keep outline + sparkle      |

Under a deuteranopia simulation coral and felt grass become nearly identical (OKLab ΔE 0.01), while `hero-primary`
vs felt grass stays distinct (ΔE 0.34). NPCs follow the same rule: their main color passes against `felt-grass` and
`sand-path`, or they rely on the mandatory outline.

## Lighting

"Daylight in a room": warm key from upper-left-front of the camera, cool soft sky fill, colored soft shadows.

| Light         | Color                                                                          | Intensity | Direction                                                                                                         |
| ------------- | ------------------------------------------------------------------------------ | --------- | ----------------------------------------------------------------------------------------------------------------- |
| Key           | `#FFF0D9`                                                                      | 2.2       | `elevationDeg` 55, `azimuthDeg` 35 ([convention](principles.md#4-lighting-rig)): shadows fall down-right and away |
| Hemisphere    | sky `#CFE4FF` / ground `#E9D3B4`                                               | 1.0       |                                                                                                                   |
| Ambient floor | `#F2E8FF`                                                                      | 0.15      |                                                                                                                   |
| Shadows       | PCF, 2048 (high), radius 3 texels, tint `#5A5B9E` at 0.45, min brightness 0.58 |           |                                                                                                                   |
| Shading       | `soft` (`toonMix` 0) with wrap 0.30 (no hard toon bands)                       |           |                                                                                                                   |

Time-of-day variants (blend between them in OKLab over 2–5 s when time changes). These are art
direction for a future day cycle (STY-12); the preset ships the static Lighting Moods below, and a
Game fades between Moods with a Style Layer:

| Variant | Key color | Key intensity | Key elevation | Hemisphere sky / ground | Shadow tint | Grade                                                      |
| ------- | --------- | ------------- | ------------- | ----------------------- | ----------- | ---------------------------------------------------------- |
| Morning | `#FFE6C7` | 1.9           | 30°           | `#D7E6FF` / `#F0D6C0`   | `#6A63A8`   | saturation 1.04, cool lift                                 |
| Noon    | `#FFF0D9` | 2.2           | 55°           | `#CFE4FF` / `#E9D3B4`   | `#5A5B9E`   | default                                                    |
| Evening | `#FFC79A` | 1.8           | 20°           | `#F3C8D8` / `#E8B48E`   | `#6B4E9A`   | saturation 1.10, warm gain                                 |
| Night   | `#BFD0FF` | 0.9           | 45° (moon)    | `#4A5B9A` / `#3A3560`   | `#2F2F6B`   | lamps on (`#FFD9A0`, 5, distance 6 m), min brightness 0.45 |

### Lighting Moods (M21, STY-14)

The preset ships three Lighting Moods (`moods` in `diorama.style.json`). The active Mood is merged
over the preset's own values before blending, so a Style Zone that names another Mood cross-fades
value by value (colours in OKLab). The preset's own values **are** `warm-afternoon`: that Mood
overrides nothing. Values below are TUNED (M21 §4.4); anything a Mood does not list keeps the
`warm-afternoon` value.

| Mood                       | Key                                    | Sky and fill                                                               | Haze                                                                                               | Environment (intensity / reflection) | Shafts (strength, motes) |
| -------------------------- | -------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------ | ------------------------ |
| `warm-afternoon` (default) | `#FFF0D9` 2.2, 55° / 35°               | as the Lighting table                                                      | fog `horizon` 45–120 m at 0.35, `skyAmount` 0.25                                                   | 0.8 / 0.6                            | 0.3, 0.2 (`#FFF2D0`)     |
| `misty-morning`            | `#FFF6EA` 1.8, 50° / 130° (ahead-left) | hemisphere `#CFE3D2` / `#D9D2B0`; palette sky `#D3E2D6`, horizon `#E2EADF` | fog `#C9D8C0` 0–80 m at 1.0 (half-faded at 40 m), height density 0.25 falloff 0.6, `skyAmount` 0.6 | 0.9 / 0.5                            | 1.0, 0.4 (`#FFF4DC`)     |
| `bright-noon`              | `#FFFFFF` 2.4, 70°                     | palette sky `#BFE0FF`; shadow softness 2 texels (short, crisp)             | fog at 0.15, `skyAmount` 0.05                                                                      | 0.8 / 0.6                            | 0, 0                     |

## Environment kit

All pieces sit on a **1 m grid**; terrain height steps are **0.5 m**. Bevel rules from
[principles.md](principles.md#21-bevels-and-roundness).

| Piece           | Shape recipe                                                                                                                                                                                                          | Material                                               | Size                                      |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ----------------------------------------- |
| Ground (felt)   | Heightfield with rounded cliff edges (bevel 0.15 m), cliffs as rounded "cake layers" 0.5 m tall                                                                                                                       | `felt` grass top, `clay` cliff sides                   | 1 m cells                                 |
| Felt grass      | Shader fuzz (sheen 0.8) + low-freq color noise (scale 3 m, ±0.04 L); optional tufts: clusters of 3–7 rounded cones 8–15 cm tall                                                                                       | `felt`                                                 | tuft density 2/6/12 per m² (low/med/high) |
| Paths           | Inset 2 cm into grass with soft rounded edges, slightly lighter at center                                                                                                                                             | `clay` (sand path color)                               | 1–3 m wide                                |
| Trees           | Tapered trunk (radius 0.18–0.25 m, height 1.0–1.8 m); canopy = 1–4 overlapping spheres/blobs (radius 0.8–1.4 m), displaced by low-freq noise (amplitude 6 %), vertical gradient light top → dark underside            | trunk `wood`, canopy `felt` or `clay`                  | total 2.5–4.5 m                           |
| Bushes          | 2–3 merged spheres, squashed to height ratio 0.7                                                                                                                                                                      | `felt`                                                 | 0.6–1.2 m                                 |
| Flowers         | Stem (2 cm radius) + 5–6 rounded petals around a disc center; heads 1.3× oversized                                                                                                                                    | `vinyl`                                                | 0.25–0.4 m                                |
| Rocks / pebbles | Ellipsoids squashed to height ratio 0.55–0.8, low-freq displacement 5–10 %, no sharp facets; cluster 1 large + 2 small                                                                                                | `clay` or `ceramic` (wet look near water)              | 0.3–2 m                                   |
| Buildings       | Stacked toy blocks: rounded-box walls (bevel 0.08 m), visible seam grooves (2 cm wide, 1 cm deep) between modules, oversized round windows/doors, chunky roof slabs or tiles                                          | walls `wood`/`ceramic`, roof `ceramic`/`glossyPlastic` | 3–5 m footprint, 1 m modules              |
| Fences          | Posts 8 cm thick with domed tops, rails 5 cm, gaps ≥ 15 cm                                                                                                                                                            | `wood`                                                 | 1 m segments                              |
| Water           | Flat surface with gel material; depth-based color (shallow → deep over 1.5 m depth); foam rim where depth < 0.25 m; vertex bob 3 cm, period 2.5 s; soft procedural caustics on the floor (scale 0.8 m, strength 0.15) | `gelWater` (transmission 0.35, roughness 0.08)         | —                                         |
| Bridges         | Planks 0.25 m wide with 2 cm gaps, rope posts with rounded caps                                                                                                                                                       | `wood`                                                 | 1 m segments                              |
| Props           | Barrels, crates, pots, signposts, lamps, mailboxes, benches: one dominant shape + 1–2 details, 1.2–1.5× oversized                                                                                                     | `wood`, `ceramic`, `vinyl`                             | 0.5–1.5 m                                 |

### Felt grass recipe (TSL, applied to the ground's top faces)

1. Base albedo `felt-grass`; low-frequency simplex noise (scale 3 m) shifts L by ±0.04 and hue by ±6° toward
   `felt-grass-light` / `grass-shade`.
2. Fuzz micro detail ([principles §5.1](principles.md#51-micro-detail-recipes-procedural-tsl)): normal 0.15,
   fiber flecks (sparse 1–3 mm lighter streaks) at 3 % coverage.
3. `felt` family: roughness 0.95, sheen 0.8 with sheen color = albedo lightened 30 % (L +0.12), sheen roughness 0.6 —
   this gives the soft velvety glow at grazing angles that reads as flocking.
4. Ground-contact darkening and AO as in principles §6; never a specular highlight.
5. Optional tufts (instanced, cosmetic generator): clusters of 3–7 rounded cones 8–15 cm tall, same material, swaying.

### Gel water recipe (TSL)

1. Flat mesh at water level; read scene depth behind the surface → `waterDepth` in meters.
2. Color: `mix(water-shallow, water, smoothstep(0, 0.5, waterDepth))`, then toward `water-deep` with
   `smoothstep(0.5, 1.5, waterDepth)` (OKLab lerp).
3. Material `gelWater`: roughness 0.08, clearcoat 1.0 (roughness 0.05), IOR 1.33, transmission 0.35 (high quality)
   so the floor shows through softly; on medium/low quality no transmission, opacity 0.85 instead.
4. Gel look: fresnel `pow(1 - N·V, 4)` adds up to +0.25 L of `sky` color; a broad soft specular from the key light
   (roughness 0.08) makes the surface look like glossy jelly, not like real water.
5. Foam rim: where `waterDepth` < 0.25 m and along intersecting objects, draw `foam` with a soft edge band
   (inner edge `smoothstep(0.25, 0.10, waterDepth)`), wobbling ±3 cm with 2 octaves of noise moving 0.1 m/s, pulsing
   width ±15 % over 3 s.
6. Motion: vertex bob 3 cm, period 2.5 s; normals from two scrolling low-frequency noise layers (scale 1.5 m and 4 m,
   0.05 and 0.03 m/s, strength 0.15) — no high-frequency ripples.
7. Caustics on the floor below (high quality): animated cellular noise, scale 0.8 m, strength +0.15 L, fade out
   beyond 1.5 m depth.

## Characters

Chibi toy figures with smooth satin vinyl skin.

| Property              | Default                                                                                                                                                     | Range     |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| Total height (player) | 1.0 m                                                                                                                                                       | 0.8–1.3 m |
| Head height ratio     | 0.42 of total height                                                                                                                                        | 0.33–0.50 |
| Head shape            | slightly wider than tall (1.1 : 1)                                                                                                                          | —         |
| Eyes                  | glossy ovals, `#2B2440`, 2 white highlights (large top-left, small bottom-right), height 22 % of head                                                       | 18–30 %   |
| Eye material          | `glossyPlastic`: roughness 0.10, clearcoat 1.0; highlights are fixed decals (they never move with light) so the eyes always sparkle                         | —         |
| Colors                | main clothing/body `hero-primary`, details `hero-accent`, skin/face `cream`; NPCs pick a main color that passes the [readability check](#readability-check) | —         |
| Eye spacing           | 0.9× eye width between eyes                                                                                                                                 | —         |
| Mouth                 | small simple shape or none; expressive variants swapped as decals                                                                                           | —         |
| Limbs                 | short stubby capsules, mitten hands, rounded feet 1.2× oversized                                                                                            | —         |
| Material              | `vinyl`: roughness 0.40, sheen 0.2, clearcoat 0.25, wrap 0.25                                                                                               | —         |
| Clothing              | separate chunky shapes (`fabric` or `vinyl`), 1–2 accent colors                                                                                             | —         |
| Animation scale       | squash & stretch clamp 0.8–1.2, exaggeration multiplier 0.6 (Storybook = 1.0)                                                                               | —         |
| Walk speed            | 3.5 m/s, run 6 m/s; footstep bounce 3 cm per step                                                                                                           | —         |

## Ambient life

| Element             | Behavior                                                                                     |
| ------------------- | -------------------------------------------------------------------------------------------- |
| Grass, flowers      | Sway 2–4°, period 3–5 s; push away from characters within 0.6 m (bend 15°, spring back)      |
| Trees               | Canopy breathes 1.5 % scale, period 4–6 s; leaf puff particles when bumped                   |
| Water               | Bob 3 cm; slow foam rim pulse (period 3 s); occasional ripple rings                          |
| Critters            | Butterflies (paper-craft wings, flap 6 Hz), birds hopping, fish shadows; 2–6 per board       |
| Chimneys            | Puff particles (felt balls, cream `#F6EBD9`) every 1.5–2.5 s, rise 0.6 m/s, grow then shrink |
| Cloud shadows       | Large soft noise (scale 25 m) multiplied over the scene at strength 0.08, drift 0.5 m/s      |
| Floating dust motes | 10–20 sparkles per board in sunlit areas, slow drift, twinkle                                |

## Example Level

A village board, written as the kind of data an agent produces for a Level Asset (illustrative shape; the real Level
schema lives in `@toyart/world`):

```jsonc
{
  "style": "diorama",
  "timeOfDay": "noon",
  "board": { "size": [20, 14], "ground": "felt-grass", "border": "hedge" },
  "terrain": [
    { "type": "plateau", "rect": [0, 0, 20, 5], "height": 0.5 }, // raised back strip
    { "type": "path", "points": [[10, 14], [10, 7], [3, 4]], "width": 2 }
  ],
  "water": [{ "type": "pond", "center": [15, 10], "radius": 2.5, "depth": 1.2 }],
  "place": [
    { "prefab": "house-block-small", "at": [6, 2.5], "roof": "coral", "walls": "light-wood" }, // focal landmark
    { "prefab": "tree-puffy", "at": [2, 9], "canopyCount": 3, "seed": 11 },
    { "prefab": "tree-puffy", "at": [18, 4], "canopyCount": 2, "seed": 12 },
    { "prefab": "fence-wood", "from": [12, 8], "to": [18, 8] },
    { "prefab": "rock-cluster", "at": [13, 12], "seed": 4 },
    {
      "scatter": "flowers",
      "area": [1, 6, 8, 13],
      "density": 1.5,
      "colors": ["sunflower", "bubblegum", "lavender"]
    }
  ],
  "ambient": ["butterflies", "chimney-puff", "cloud-shadows"]
}
```

Checks for this Level: one focal landmark (the coral-roofed house), 60/30/10 color split (green felt / sand + wood +
water / coral + flowers), exits marked by gaps in the hedge, the player always inside the tilt-shift sharp band.
