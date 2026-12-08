# Preset "Storybook" (side-scrolling 2.5D platformer)

3D toy models on a mostly 2D gameplay plane, seen from the side. Very vivid, high-saturation primaries and candy colors,
clean shapes, soft toon shading with a 3-band ramp, a bright rim light and minimal or no dark outlines. Ground is made of
chunky rounded blocks with thick grass caps and patterned soil. The world is alive: plants have faces, props bop to the
music, collectibles sparkle, and levels can suddenly **transform** (palette, gravity, camera, scale, objects coming alive).
Character animation is extremely expressive.

Preset id: `storybook`. All shared rules from [principles.md](principles.md) apply; this file lists only the values.
The shipped values live in [`packages/style/presets/storybook.style.json`](../../packages/style/presets/storybook.style.json),
the source of truth since M03 ([ADR 0039](../adr/0039-style-presets-as-json-assets.md)); this file explains them,
and the preset tests check the JSON against its palette table. The sandbox Reference Level `referenceStorybook`
shows this preset (review record: [M03](../roadmap/m03-style-system.md#art-style-review)).

## Camera rig

Gameplay happens on the plane **z = 0** (physics locks Z, see [ADR 0007](../adr/0007-rapier-physics-for-all-perspectives.md)). The camera looks along −Z from positive Z.

The numbers below are the **side-scroller rig's** (`camera.sideScroller` in the preset JSON). The preset's
three-quarter `camera.*` numbers equal Diorama's, so a Diorama/Storybook Preset Blend never swings the camera
([ADR 0039](../adr/0039-style-presets-as-json-assets.md)).

| Parameter             | Default                                                                                                                          | Range   | Notes                                                              |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------ |
| Projection            | perspective                                                                                                                      | —       | `nearOrtho` variant: FOV 8°, distance 75 m (almost no perspective) |
| Vertical FOV          | 20°                                                                                                                              | 14–30°  |                                                                    |
| Distance              | 30 m                                                                                                                             | 22–40 m | Visible height 2·30·tan(10°) ≈ 10.6 m; width at 16:9 ≈ 18.8 m      |
| Pitch                 | 4° looking down                                                                                                                  | 0–10°   | Shows the top of grass caps                                        |
| Vertical offset       | +1.5 m above target                                                                                                              | 0.5–3 m | Player sits slightly below screen center                           |
| Horizontal look-ahead | 2.5 m in facing/move direction                                                                                                   | 1–4 m   | Blends over 0.6 s; reverses only after 0.25 s of opposite movement |
| Follow damping X      | spring "soft" (stiffness 120, damping 20)                                                                                        | —       | Dead zone ±0.75 m                                                  |
| Follow damping Y      | platform snapping: Y follows the last grounded height (lerp 3/s); while airborne only when the player leaves a 2.5 m tall window | —       | Avoids camera bobbing on every jump                                |
| Fall look-down        | when falling > 1 s, offset −2 m over 0.4 s                                                                                       | —       |                                                                    |
| Bounds                | camera clamped to level bounds with 0.5 s soft stop                                                                              | —       |                                                                    |
| Near / far            | 1 m / 400 m                                                                                                                      | —       | L4 and beyond (> 50 m) are paper-craft cards                       |

The player (1.1 m tall) occupies about 1/10 of the screen height.

## Parallax layers

Near layers are real 3D geometry; parallax comes from perspective. Far layers are paper-craft cards
(see [ADR 0018](../adr/0018-asset-formats-and-3d-first-representation.md)) placed at depth, or — on low quality — moved with a scroll factor to fake depth.

| Layer | Name            | Z depth       | Content                                                            | Atmospheric tint*  | Blur (high quality) | Scroll factor (fallback) |
| ----- | --------------- | ------------- | ------------------------------------------------------------------ | ------------------ | ------------------- | ------------------------ |
| L0    | Foreground      | +3 to +6 m    | Occluding bushes, grass blades, flowers; sparse (≤ 15 % of screen) | 0 %, value −0.08 L | 3 px                | 1.3                      |
| L1    | Gameplay        | −1 to +1 m    | Blocks, platforms, characters, collectibles                        | 0 %                | 0                   | 1.0                      |
| L2    | Near background | −3 to −10 m   | Decor blocks, trees, fences, rolling hill fronts                   | 8 %                | 0                   | 0.8                      |
| L3    | Mid hills       | −15 to −35 m  | Rolling patterned hills (stripes, dots), big trees                 | 22 %               | 1 px                | 0.5                      |
| L4    | Far hills       | −50 to −120 m | Paper-craft hill cutouts with edge thickness and outline           | 40 %               | 2 px                | 0.25                     |
| L5    | Clouds          | −150 m        | Painted puffy cloud cards, drift 0.3 m/s                           | 50 %               | 2 px                | 0.1                      |
| L6    | Sky             | backdrop      | Vertical gradient (sky top → horizon), optional sun disc           | —                  | —                   | 0.0                      |

\* Atmospheric tint = OKLab lerp toward the palette's **horizon** color by the given amount (L and hue move toward the
horizon; chroma drops with it, which is intended — far layers must never out-saturate the gameplay layer).

Rules: gameplay-layer surfaces have the highest contrast and chroma; each layer further back reduces contrast by
~15 %. Nothing in L2–L6 may use the reserved gameplay slots (`hero-primary`, `collectible`, `hazard`, `hazard-stripe`).

## Palettes

Very vivid, high-saturation primaries and candy colors. OKLCH chroma 0.14–0.24 for gameplay elements. Palettes are
referenced as `storybook/<id>` (e.g. `storybook/twilight`); the first column is the palette **slot id**.

| Slot id           | `meadow` (default)              | `candy`                         | `twilight`                      | Use                                                   |
| ----------------- | ------------------------------- | ------------------------------- | ------------------------------- | ----------------------------------------------------- |
| `sky-top`         | `#4FB3FF`                       | `#FF9FD2`                       | `#3B2E7E`                       | sky gradient top                                      |
| `horizon`         | `#BFEAFF`                       | `#FFE3F1`                       | `#FFC2CC`                       | gradient bottom + atmospheric tint                    |
| `grass-cap`       | `#5BD14A`                       | `#7FE0C9`                       | `#4CC3A0`                       | top of ground blocks                                  |
| `grass-cap-shade` | `#2E9E4F`                       | `#3FB3A8`                       | `#2A7F86`                       | cap underside / scallops                              |
| `soil`            | `#E89B4F`                       | `#F6C1E0`                       | `#7A4FA8`                       | block body                                            |
| `soil-pattern`    | `#C9733A`                       | `#E58FC0`                       | `#9C72CF`                       | dots / stripes / swirls on soil                       |
| `block-accent`    | `#FFD23F`                       | `#FFF07A`                       | `#FFC24D`                       | special and bonus blocks                              |
| `hill-near`       | `#7DDB5A`                       | `#B7F0D8`                       | `#5E5AB8`                       | L2/L3 hills                                           |
| `hill-far`        | `#A9E7A0`                       | `#D8C7FF`                       | `#8A6FC4`                       | L4 hills                                              |
| `cloud`           | `#F7FBFF` → `#E3F3FF`           | `#FFF6FB`                       | `#FFD6E0`                       | cloud cards ("white" slot, never `#FFFFFF`)           |
| `cream`           | `#FFF4DE`                       | `#FFF4EC`                       | `#F3E6FF`                       | puffs, dust, smoke, paper cores                       |
| `hero-primary`    | `#E8333B`                       | `#E33A88`                       | `#FF6B6B`                       | player body (reserved)                                |
| `hero-accent`     | `#3D7BFF`                       | `#7A5CFF`                       | `#7FDBFF`                       | player details                                        |
| `collectible`     | `#FFC21A`                       | `#FFC21A`                       | `#FFD84D`                       | coins/stars (always warm gold; reserved)              |
| `hazard`          | `#5E22A8`                       | `#5B2A86`                       | `#5A1A5E`                       | spikes, enemies' danger parts (always dark; reserved) |
| `hazard-stripe`   | `#FFF4DE`                       | `#FFE3F1`                       | `#FFD1E8`                       | light bands on hazards (always light)                 |
| `flower-1..3`     | `#FF6FB5`, `#FFE14D`, `#8A7BFF` | `#FF8A5C`, `#70D6FF`, `#C9F26B` | `#FF9EC4`, `#9BE8FF`, `#FFE14D` | living plants, decor                                  |
| `shadow-tint`     | `#4B4FBF`                       | `#8A5FC9`                       | `#2C2A6E`                       | strength 0.55 (hue only, see principles §3.4)         |
| `rim`             | `#FFFFFF`                       | `#FFF0FA`                       | `#FFD1E8`                       | rim color (a light color, so white is allowed)        |
| `ink`             | `#2B2457`                       | `#4A2B5E`                       | `#1E1A40`                       | eyes, faces, text                                     |

The hazard rule is the same in every palette — **hazards are the darkest saturated objects on screen, banded with
light stripes** — so players learn it once and it survives color-vision deficiencies and palette shifts.

UI tokens use the same structure as Diorama with Storybook values: `panel` `#FFFCF5`, `border` `#2B2457` at 3px,
`primary` `#FF4D4D` (toy depth `#D31728`, `on-primary` `#2B2457`, 4.3:1 — labels must be large text), `secondary`
`#3D7BFF` (toy depth `#1A54D5`, `on-secondary` `#FFFFFF`, 3.8:1 — large text), `text` `#2B2457` (13.7:1 on the
panel), `focus` `#3D7BFF`, `danger` `#5E22A8` (toy depth `#3C0074`, panel label), `success` `#2E9E4F` (toy depth `#007731`),
`warning` `#FFD23F` (toy depth `#D6AB00`), `panel` toy depth `#D7D4CE`, display font Fredoka 700. UI colors stay fixed during palette shifts.

### Readability check

OKLCH lightness of gameplay colors against what is actually behind them: the horizon band and L2/L3 hills (after
the full Parallax Layer transform: atmospheric tint, then contrast around L 0.75) behind the player, the grass caps
under items. Required ΔL ≥ 0.15 (principles §3.5).

| Palette    | `hero-primary` vs horizon / L2 hill / grass cap | `hazard` vs hero / grass cap / sky-top | `collectible` vs hazard / hero | Collectible vs backgrounds   |
| ---------- | ----------------------------------------------- | -------------------------------------- | ------------------------------ | ---------------------------- |
| `meadow`   | 0.61 vs 0.91 / 0.81 / 0.77 → 0.30 / 0.21 / 0.16 | 0.42 → 0.19 / 0.34 / 0.32              | 0.85 → 0.42 / 0.24             | 0.02–0.11: outline required  |
| `candy`    | 0.62 vs 0.94 / 0.91 / 0.84 → 0.32 / 0.29 / 0.22 | 0.40 → 0.22 / 0.44 / 0.41              | 0.85 → 0.45 / 0.22             | 0.01–0.10: outline required  |
| `twilight` | 0.71 vs 0.87 / 0.58 / 0.74 → 0.16 / 0.13 / 0.03 | 0.35 → 0.36 / 0.39 / 0.01              | 0.89 → 0.54 / 0.18             | ≥ 0.15 except horizon (0.02) |

Known weak spots and their fixes: twilight hero vs the L2 and L3 hills (ΔL 0.13 after the L2 transform, 0.12 vs L3; the white-pink rim at intensity 0.7 and the back light outline the silhouette; `READABILITY_EXCEPTIONS` records the L2 pair) and vs grass cap (the cap is under the feet, and the blob shadow plus rim
separate them); twilight hazards against the dark sky-top (light stripes and rim carry them); collectibles in every
palette (default outline on, bloom, sparkle, spin). Simulated deuteranopia ΔE between hero and hazard: meadow 0.34,
twilight 0.41.

## Toon shading

| Parameter         | Default                                                                                                                                                            | Range                |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------- |
| Shading mode      | `toon` (`toonMix` 1), 3 bands                                                                                                                                      | 2–3 bands            |
| Band thresholds   | on wrapped N·L (wrap 0.2): shadow < 0.30 ≤ mid < 0.68 ≤ light                                                                                                      | ±0.1                 |
| Band values       | shadow 0.62, mid 0.86, light 1.00 (multiplier on albedo)                                                                                                           | shadow 0.5–0.75      |
| Band softness     | 0.04 (smoothstep width between bands)                                                                                                                              | 0.01–0.10            |
| Shadow band color | shadow-tint formula of principles §3.4 with `shadowStrength` 0.55 (hue shifts to violet-blue)                                                                      | —                    |
| Toon specular     | threshold 0.92, softness 0.03, intensity 0.45, white                                                                                                               | glossy families only |
| Rim               | power 2.5, intensity 0.70, color = palette `rim`, mask `smoothstep(-0.3, 0.3, N·L)`                                                                                | intensity 0.4–0.9    |
| Outlines          | **off** on characters and environment; **on** (1.5 px, opacity 0.9, colored) on collectibles and hazards — required by the [readability check](#readability-check) | 1–2 px               |
| Cast shadows      | on, PCF, shadow strength 0.55, min brightness 0.60; plus blob shadow under characters (opacity 0.4)                                                                | —                    |

Step-by-step band ramp (inside the toy lighting model, principles §5): `w = saturate((N·L + 0.2) / 1.2)`;
`d = mix(0.62, 0.86, smoothstep(0.30 - 0.02, 0.30 + 0.02, w))`; `d = mix(d, 1.00, smoothstep(0.68 - 0.02, 0.68 + 0.02, w))`;
multiply by `keyShadow` before banding so cast shadows snap to the shadow band too. For 2 bands drop the middle step
(threshold 0.45, values 0.65 / 1.00).

Post FX:

| Effect      | Storybook value                                                                                                                                                                                                                                                  |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AO          | radius 0.4 m, intensity 0.45, tinted                                                                                                                                                                                                                             |
| Bloom       | threshold 0.85, strength 0.30, radius 0.5 (collectibles and sparkles glow)                                                                                                                                                                                       |
| DoF         | `stage` mode: gameplay plane always sharp; background blur `maxBlurPx · saturate((d − 10 m) / 40 m)` where `d` = distance behind z = 0 and `maxBlurPx` = 2 (L3 ≈ 0.3–1.3 px, L4+ = 2 px); foreground L0 (in front of z = +3 m) blurred 3 px (`foregroundBlurPx`) |
| Color grade | saturation 1.12, contrast 1.05, lift `horizon` color at 2 %, no gain                                                                                                                                                                                             |
| Vignette    | intensity 0.12, smoothness 0.6, color = palette `ink`                                                                                                                                                                                                            |
| Grain       | off                                                                                                                                                                                                                                                              |

## Lighting

| Light      | Color                            | Intensity | Direction                                                                                                                   |
| ---------- | -------------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------- |
| Key        | `#FFF6E5`                        | 2.6       | `elevationDeg` 47, `azimuthDeg` 32 (direction toward the light ≈ (−0.5, 1, 0.8) normalized): front-left                     |
| Hemisphere | sky `#CDEBFF` / ground `#FFE2B8` | 1.1       |                                                                                                                             |
| Ambient    | `#FFFFFF`                        | 0.20      |                                                                                                                             |
| Back light | `#FFFFFF`                        | 0.6       | `DirectionalLight`, no shadows, `elevationDeg` 30, `azimuthDeg` 180 (from behind the stage) — boosts the rim on silhouettes |

Angles follow the camera-relative [light direction convention](principles.md#4-lighting-rig).

### Lighting Moods (M21, STY-14)

The preset ships three Lighting Moods (`moods` in `storybook.style.json`). The active Mood is
merged over the preset's own values before blending, so a Style Zone that names another Mood
cross-fades value by value (colours in OKLab). The preset's own values **are** `soft-daylight`:
that Mood overrides nothing. Values below are TUNED (M21 §4.4); anything a Mood does not list
keeps the `soft-daylight` value.

| Mood                      | Key and back light                                     | Sky                                                 | Haze                                                 | Environment (intensity / reflection) | Shafts (strength, motes)                     |
| ------------------------- | ------------------------------------------------------ | --------------------------------------------------- | ---------------------------------------------------- | ------------------------------------ | -------------------------------------------- |
| `soft-daylight` (default) | as the Lighting table                                  | as the palette                                      | none (fog opacity 0)                                 | 0.7 / 0.5                            | 0, 0                                         |
| `golden-backlight`        | key `#FFD9A0`, 25° / 155°; back light `#FFD9A0` at 0.9 | palette horizon `#F7DDB0`                           | amber fog `#F2C27A` 30–250 m at 0.3, `skyAmount` 0.5 | 0.8 / 0.6                            | 1.2, 0.6 (`#FFE2B0`, decay 0.96, length 0.6) |
| `bright-noon`             | key `#FFFFFF`, 65°                                     | palette sky `#BFE0FF`; white clouds at coverage 0.3 | none                                                 | 0.7 / 0.5                            | 0, 0                                         |

## Block / terrain kit

Unit = **1 m**. All gameplay geometry snaps to a 0.5 m grid on X/Y.

| Piece              | Recipe                                                                                                                                                                                                                                                                    | Sizes                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Ground block       | Rounded box (bevel 0.08 m), depth (Z) 3 m so it reads as a solid slab from the side; front face bulges 2 %                                                                                                                                                                | 1×1, 2×1, 4×1, 4×2 (W×H)                     |
| Grass cap          | Separate rounded slab on top, thickness 0.30 m (0.25–0.35), overhang 0.06 m on all sides, front lip with drooping scallops (width 0.25 m, depth 0.08 m, random ±20 %)                                                                                                     | follows block width                          |
| Soil patterns      | Procedural on soil faces in object space; one pattern per biome: `dots` (radius 0.06–0.12 m, spacing 0.35 m, jitter 30 %), `pebbles` (ellipses 0.08–0.18 m, random rotation), `stripes` (width 0.12 m, angle 20°, spacing 0.3 m), `swirls` (spiral strokes radius 0.15 m) | color = soil pattern slot, ±0.04 L variation |
| Floating platform  | Grass-capped slab 3×1 (2–6 m wide), underside rounded like a pillow, optional dangling roots or tassels                                                                                                                                                                   | 0.75–1.0 m thick                             |
| Slopes             | 22.5° and 45° wedges with rounded crests; grass cap follows the slope                                                                                                                                                                                                     | 2×1, 1×1                                     |
| One-way platform   | Thin cap only (0.3 m), no soil; slightly lighter cap color                                                                                                                                                                                                                | 2–4 m                                        |
| Moving platform    | Platform with a visible toy mechanism (chunky bolt heads, gears as rounded discs); easeInOutSine paths, pause 0.5 s at ends                                                                                                                                               | —                                            |
| Bonus block        | Glossy `glossyPlastic` cube in block-accent color with a simple embossed shape (star, heart, dot); squash 0.85 on hit, pop item                                                                                                                                           | 1×1                                          |
| Hazards            | Rounded, never realistic: spiky balls with cone spikes capped by spheres; `hazard` body with 2–4 `hazard-stripe` bands (band width 15 % of the object height); slow pulse scale ±4 % at 1.5 Hz                                                                            | —                                            |
| Background hills   | Half-ellipse extrusions (3D, L2–L3) with stripe/dot patterns, layered 3–5 deep; color `hill-near`, pattern = hill color L −0.06                                                                                                                                           | 6–40 m wide                                  |
| Paper-craft layers | Cutout cards per [principles §5.2](principles.md#52-paper-craft-cutouts-secondary-renderable): far hills (`hill-far`) with 1 % edge thickness, painted cloud cards (`cloud`) with 3 cm edges, 1 px colored outline, wobble ±1° over 4 s                                   | L4–L5                                        |

## Living environment

| Rule              | Details                                                                                                                                                                                                                |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Faces             | Bushes, flowers, clouds, some blocks get simple faces: 2 ink ovals (eye height 18 % of the object's face area height, spacing 1.2× eye width), optional small mouth; faces are decals/procedural texture, not geometry |
| Blinking          | every 2–6 s random, 120 ms; 15 % chance of double blink                                                                                                                                                                |
| Looking           | Eyes (pupil offset up to 30 % of eye radius) track the player within 6 m; return to center over 0.5 s                                                                                                                  |
| Reactions         | Player lands within 1.5 m → face squints and object squashes 0.9 for 150 ms; player stomps → surprised face                                                                                                            |
| Beat bop          | Entities with a `beatBop` component squash on every beat: scale Y 0.92 / XZ 1.04 over 80 ms (`easeOutQuad`), recover with spring "bouncy"                                                                              |
| Beat groups       | `everyBeat`, `offBeat` (half-beat delay), `everyBar` (big bop 0.85), `everyTwoBeats`; mix groups so not everything moves together (e.g. flowers `everyBeat`, bushes `offBeat`, clouds `everyBar`)                      |
| Beat source       | Musical beat events from `@toyart/audio` (scheduled on the audio clock, compensated for output latency); without music, an internal 110 BPM clock                                                                      |
| Sway              | Plants sway 3–6° with period = 2 bars of the current tempo                                                                                                                                                             |
| Collectible shine | Spin 1 revolution / 1.6 s (linear), bob 8 cm period 1.2 s, sparkle glint every 0.8–1.5 s, bloom via emissive 0.4                                                                                                       |

## Particles

| Effect          | Shapes                          | Count      | Size (m)                          | Speed (m/s)   | Life (s) | Accel. Y (m/s², +Y up) | Colors                         |
| --------------- | ------------------------------- | ---------- | --------------------------------- | ------------- | -------- | ---------------------- | ------------------------------ |
| Collect burst   | 4-point & 5-point stars         | 6–10       | 0.12–0.20                         | 3–5 radial    | 0.5      | −6                     | `collectible` + `cream`        |
| Landing puff    | felt puffs (3 merged spheres)   | 3–5        | 0.25–0.40 (grow ×1.4 then shrink) | 1–2 sideways  | 0.35     | 0                      | `cream` or ground color        |
| Run dust        | small puffs                     | 1 per step | 0.15–0.25                         | 0.5 backward  | 0.3      | 0                      | cream                          |
| Jump ring       | flat ring at feet               | 1          | 0.3 → 1.0                         | —             | 0.25     | 0                      | `cream` at 70 % opacity        |
| Confetti        | paper quads 0.08 × 0.04         | 20–40      | —                                 | 4–7 up-cone   | 1.5      | −4, drag 2             | `flower-1..3` + `block-accent` |
| Smoke cloud     | puffy sphere clusters           | 4–8        | 0.4–0.8                           | 0.5–1.5       | 0.8      | +0.5 (rises)           | `cream` / pale lavender        |
| Sparkle twinkle | 4-point star, scale pulse       | 1–3        | 0.10–0.18                         | 0             | 0.4      | 0                      | emissive white + `collectible` |
| Hit stars       | 5-point stars circling the head | 3–5        | 0.12                              | orbit 1 rev/s | 1.0      | 0                      | yellow `#FFE14D`               |
| Enemy pop       | puff + confetti + 1 big star    | 1+12+1     | 0.6 puff                          | —             | 0.6      | −4                     | enemy body color + `cream`     |

## Characters

Rounded mascot toys: one big soft body mass, readable in profile because the camera always sees them from the side.

| Property              | Default                                                                                                                                                       | Range     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| Total height (player) | 1.1 m (≈ 1/10 of the screen height)                                                                                                                           | 0.9–1.4 m |
| Head height ratio     | 0.40 of total height (head and body may merge into one rounded blob)                                                                                          | 0.35–0.50 |
| Silhouette            | Must read in pure side view: nose/snout, hat brim, ears or tail stick out 10–25 % of body width                                                               | —         |
| Eyes                  | tall glossy ovals in palette `ink`, height 24 % of head, 1 large + 1 small highlight decal; visible from the side (eyes sit on the side-facing ¾ of the head) | 20–30 %   |
| Limbs                 | short capsules, mitten hands, big rounded shoes 1.3× oversized (they sell the squash on landing)                                                              | —         |
| Material              | `vinyl` with toon bands: roughness 0.40, clearcoat 0.25, sheen 0.2, toon specular on                                                                          | —         |
| Colors                | body `hero-primary`, details `hero-accent`, face/belly `cream`; enemies use their own body color plus `hazard` only on danger parts                           | —         |
| Outline               | none; separation comes from rim 0.70 + back light 0.6 + blob shadow                                                                                           | —         |
| Run / jump            | run 7 m/s; the character controller's "game feel" knobs live in `@toyart/physics`, the poses below in `@toyart/animation`                                     | —         |

## Character animation exaggeration

Exaggeration multiplier **1.0** (Diorama 0.6). Squash & stretch clamp 0.6–1.4. Volume preserved (perpendicular axes
`1/sqrt(s)`).

| Moment            | Pose / scale                                                                    | Timing                                       |
| ----------------- | ------------------------------------------------------------------------------- | -------------------------------------------- |
| Jump anticipation | squash Y 0.80, lean back 5°                                                     | 60 ms (4 frames) — may overlap jump buffer   |
| Takeoff           | stretch Y 1.25                                                                  | instant, relax to 1.08 over 150 ms           |
| Rising            | stretch 1.08, arms up                                                           | until apex                                   |
| Apex hang         | neutral 1.0, small spread pose                                                  | 80–120 ms (physics: gravity × 0.5 near apex) |
| Falling           | stretch Y 1.10, arms flail                                                      | while falling                                |
| Landing           | squash Y 0.70 at contact → overshoot 1.08 → 1.0                                 | 50 ms → 90 ms → 90 ms                        |
| Run               | lean 10° (8–14°) into motion, 5 cm bounce per step, steps at 7 Hz at full speed | —                                            |
| Skid / turn       | squash 0.85 + lean opposite 15°, dust puff                                      | 100 ms                                       |
| Wall slide        | stretch toward wall 1.1                                                         | —                                            |
| Hurt              | squash 0.7 ↔ stretch 1.3 jitter, flash, eyes swap to "X" or swirl               | 3 cycles in 240 ms                           |
| Victory           | big jump, 360° spin, star burst                                                 | 1.2 s                                        |
| Idle              | breathing 3 % at 3 s period; after 6 s idle, a fidget animation                 | —                                            |

## World transformation events

A level can suddenly change palette, gravity, camera angle, scale or bring objects to life. The style system supports
this with **animated style overrides** (see [style-system.md](style-system.md#runtime-blending-and-overrides)).

| Event type         | Style side (this doc)                                                                                                           | Gameplay side (other packages)       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| Palette shift      | Override `palette` (e.g. `meadow` → `twilight`); blend 0.8 s in OKLab                                                           | —                                    |
| Gravity change     | Particle gravity follows; idle props tilt toward new "down"; floaty sway ×2                                                     | `@toyart/physics` gravity vector     |
| Camera change      | Override camera `pitchDeg`/`yawDeg`/`fovDeg`/`rollDeg` (e.g. side → 35° three-quarter, or roll 180°) over 1.0 s `easeInOutSine` | Input remaps movement axes if needed |
| Scale change       | Player scale 0.5× or 2.5×, camera distance scales with it; squash pop on change                                                 | Physics collider scales              |
| Objects come alive | Enable faces + `beatBop` + walking cycles on decor whose tags match `living.awakenTags`                                         | Optional AI behaviours               |
| Music change       | Audio layer/style switch on the next bar                                                                                        | `@toyart/audio`                      |

Timing pattern for an event (defaults):

1. **Cue** (0–0.3 s): a sparkle burst at the trigger, music stinger quantized to the next beat, a short white flash
   (0.1 s, 40 % opacity) or a ring wipe.
2. **Blend in** (0.6–1.2 s): override weight 0 → 1 with `easeInOutSine`; objects pop with `easeOutBack` staggered
   20–40 ms per object by distance from the trigger (a wave spreading outward).
3. **Hold** (event duration, or until a trigger ends it).
4. **Blend out** (0.8 s): weight 1 → 0; reverse wave.

Blend rules: colors lerp in OKLab, scalars lerp, angles take the shortest path, booleans/enums switch at weight 0.5,
particle/animation counts round to integers (full table in [style-system.md](style-system.md#runtime-blending-and-overrides)).

Safety rules for every event:

- The **target** palette must pass the [readability check](#readability-check); a custom palette for an event is
  checked the same way before it ships.
- The flash in the cue respects the photosensitivity limits of principles §3.5 (≤ 40 % opacity, ≤ 3 per second, never
  saturated red) and becomes a ring wipe when "reduce flashing" is on.
- With the motion-comfort setting on, camera roll is clamped to ±15° and camera changes take ≥ 1.5 s; gravity
  changes still happen (they are gameplay), only the camera stays upright.
- Gameplay readability beats spectacle: hazards stay dark and striped, collectibles stay gold and spinning, in every
  event state.

Event data example:

```jsonc
{
  "id": "night-bloom",
  "trigger": { "type": "zone", "rect": [120, 0, 8, 10] },
  "cue": { "flash": 0.4, "stinger": "sparkle-rise", "burst": "confetti" },
  "override": {
    "palette": "storybook/twilight",
    "lighting": { "key": { "intensity": 1.4 } },
    "camera": { "pitchDeg": 12 },
    "living": { "awakenTags": ["flower", "bush"] }
  },
  "blendIn": {
    "durationS": 1.0,
    "ease": "easeInOutSine",
    "wave": { "originFromTrigger": true, "staggerMs": 30 }
  },
  "durationS": 20,
  "blendOut": { "durationS": 0.8 }
}
```

## Example level recipe

```jsonc
{
  "style": "storybook",
  "palette": "storybook/meadow",
  "music": { "style": "bouncy-meadow", "bpm": 118 },
  "length": 220, // meters along X
  "layers": {
    "foreground": { "scatter": ["bush-face", "tall-grass"], "density": 0.08 },
    "near": { "scatter": ["tree-lollipop", "fence-short", "flower-face"], "density": 0.3 },
    "mid": { "hills": { "count": 6, "patterns": ["stripes", "dots"] } },
    "far": { "paperHills": 4, "clouds": 8 }
  },
  "sections": [
    { "from": 0, "to": 40, "kind": "intro", "ground": "flat", "collectibles": "line-arcs" },
    { "from": 40, "to": 100, "kind": "platforms", "gaps": [2, 4], "floating": 5, "enemies": 3 },
    { "from": 100, "to": 120, "kind": "transform", "event": "night-bloom" },
    { "from": 120, "to": 200, "kind": "challenge", "moving": 3, "hazards": "spike-balls" },
    { "from": 200, "to": 220, "kind": "goal", "goal": "goal-pinwheel" }
  ],
  "soilPattern": "dots",
  "beatBop": { "flower-face": "everyBeat", "bush-face": "offBeat", "cloud": "everyBar" }
}
```

Checks: player always readable against the background (grayscale test), collectibles are the warmest, brightest elements,
background layers never use collectible or hazard colors, every section has living elements moving on the beat.
