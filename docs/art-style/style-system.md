# Style System (how the look maps onto the engine)

The style is **data**. A `StylePreset` is a plain, serializable object (JSON-compatible, sRGB hex colors, degrees for
angles) that describes everything in [principles.md](principles.md): palette, lighting, shading, materials, outlines,
rim, post FX, camera feel, animation feel, VFX, audio feel and UI tokens. Packages read the **resolved** style and apply
it; nothing else hard-codes look values.

> Status: implemented in M03. The binding API is [m03-runtime-api.md](../architecture/m03-runtime-api.md) §3–§4; the
> source of truth for the shape is `packages/style/src/style_preset.ts` and the generated JSON Schema
> `schemas/style-preset.schema.json` (moved there in M04, ADR 0049). The type below is an abbreviated summary.
> M21 makes it Style Preset version 3 (Lighting Moods, environment light, haze in the sky, shafts, per-family Texture
> Bakes and edge wear; [m21-runtime-api.md](../architecture/m21-runtime-api.md) §4) and adds the `ultra` Quality
> (§3); using them in a Game: [procedural-art.md](../procedural-art.md).

## Package ownership

`@toyart/style` owns the data types, the two shipped presets, mixing and runtime blending. It depends only on
`@toyart/core`. Other packages consume the resolved style; they never import each other's style code.

| Style section    | Defined in      | Applied by                                           | What it drives                                                    |
| ---------------- | --------------- | ---------------------------------------------------- | ----------------------------------------------------------------- |
| `palette`        | `@toyart/style` | `render`, `procgen`, `ui`                            | Material colors, recipe color slots, CSS variables                |
| `lighting`       | `@toyart/style` | `@toyart/render`                                     | Key/hemisphere/ambient lights, shadow settings, shadow/AO tint    |
| `shading`        | `@toyart/style` | `@toyart/render`                                     | `soft` vs `toon` node materials, ramp bands, wrap                 |
| `materials`      | `@toyart/style` | `@toyart/render` (+ `assets` importer)               | Per-family PBR ranges, micro-detail recipes                       |
| `outline`, `rim` | `@toyart/style` | `@toyart/render`                                     | Inverted hull, fresnel rim                                        |
| `post`           | `@toyart/style` | `@toyart/render`                                     | AO, bloom, DoF/tilt-shift, grade, vignette, grain, AA             |
| `camera`         | `@toyart/style` | `@toyart/render` camera rigs                         | Pitch, FOV, distance, follow springs, look-ahead                  |
| `animation`      | `@toyart/style` | `@toyart/animation`                                  | Exaggeration multiplier, squash clamps, springs, idle life        |
| `living`         | `@toyart/style` | `@toyart/animation` (+ `audio` beat events)          | Faces, blinking, beat bop groups                                  |
| `vfx`            | `@toyart/style` | `@toyart/render` particles, `@toyart/procgen` shapes | Particle presets, gravity scale, palette mapping                  |
| `audio`          | `@toyart/style` | `@toyart/audio`, `@toyart/procgen`                   | Reverb, bus levels, SFX family defaults, music mood/style rules   |
| `ui`             | `@toyart/style` | `@toyart/ui` (`ui.flush`, since M05)                 | The UI Theme: `--toy-*` CSS custom properties on the Overlay root |

The style lives in the ECS world as a **resource** (singleton, `style`), not a component, because it is global.
Per-entity deviations use a small `styleOverride` Visual Component (`{ family: "ceramic", tint: "coral",
rimScale: 0.6, outline: "always" }`), still plain serializable data. How an Entity reads to the Player (outline, blob
shadow) comes from its `readability.role` (`character`, `player`, `interactive`, `collectible`, `hazard`,
default `environment`).

Render never reads the nested preset per Frame. The resolved style of each Tick is the **Style Vector**: one flat array
of numbers laid out from the schema (OKLab colors, degrees, 0..1 weights for every render-facing switch), plus a
Palette Vector of slot colors. Render binds each channel it uses to one GPU uniform, so a style change never rebuilds a
shader ([ADR 0033](../adr/0033-style-is-a-tick-evaluated-channel-vector.md)).

## `StylePreset` type sketch

```ts
/** sRGB hex color, e.g. "#FF7B6B". */
export type Hex = `#${string}`;

/** Names of the shared material families (see principles.md §5). */
export type MaterialFamilyId =
  | "vinyl"
  | "glossyPlastic"
  | "clay"
  | "felt"
  | "wood"
  | "ceramic"
  | "fabric"
  | "paper"
  | "gelWater"
  | "collectible"
  | "emissive"
  | "paintedMetal" // appended in M03
  | "glassMarble"; // appended in M03 (13 families; each has one fixed Detail Recipe)

/**
 * A color outside `palette` that follows palette swaps: a hex, a Palette Slot id ("rim") or a palette key
 * ("ink", "shadowTint", "aoTint", "sky", "horizon", "bounce"). Used by rim, grade lift/gain, vignette, sky and fog.
 */
export type StyleColor = string;

/** A complete, serializable look. Every field has a default in the shipped presets. */
export interface StylePreset {
  id: string; // "diorama", "storybook" or a custom id
  version: 3; // bump on breaking changes to the shape (2 since M14: Audio Feel v2; 3 since M21: Lighting Moods)
  mood: string; // M21: the active Lighting Mood, a key of `moods` (TAE4015)
  moods: Record<string, LightingMood>; // M21: named light sets; at least one
  shafts: ShaftStyle; // M21: god rays and Shaft Cards (REN-34)
  palette: StylePalette;
  lighting: LightingStyle;
  shading: ShadingStyle;
  materials: Record<MaterialFamilyId, MaterialFamilyStyle>;
  outline: OutlineStyle;
  rim: RimStyle;
  post: PostStyle;
  camera: CameraStyle;
  animation: AnimationFeel;
  living: LivingStyle;
  vfx: VfxStyle;
  audio: AudioFeel;
  ui: UiTokens;
  sky: SkyStyle; // M03: gradient, sun disc, procedural clouds (REN-21)
  fog: FogStyle; // M03: distance and height fog (REN-22)
  parallax: ParallaxStyle; // M03: atmospheric look of Parallax Layers L0..L5 (storybook.md)
}
// M21 also adds fog.skyAmount (0–1: how far height and distance haze reach into the sky).

/**
 * M21 (STY-14): a named, static light set. Partial overrides of the light-related sections only
 * (MOOD_SECTIONS); anything else fails validation with TAE4015.
 */
export interface LightingMood {
  doc?: string;
  lighting?: DeepPartial<LightingStyle>;
  sky?: DeepPartial<SkyStyle>;
  fog?: DeepPartial<FogStyle>;
  shafts?: DeepPartial<ShaftStyle>;
  post?: { grade?: DeepPartial<PostStyle["grade"]>; bloom?: DeepPartial<PostStyle["bloom"]> };
  palette?: { sky?: Hex; horizon?: Hex; bounce?: Hex; shadowTint?: Hex; aoTint?: Hex };
}

/** M21 (REN-34): light shafts; god rays on high/ultra, Shaft Cards on low/medium. */
export interface ShaftStyle {
  strength: number; // 0–2; 0 = no shafts
  color: StyleColor; // "#FFF2D0" in the shipped presets
  decay: number; // god rays: sample decay per step, 0.90–0.99
  length: number; // god rays: blur length as a fraction of the screen, 0.1–1
  motes: number; // 0–1; reduced motion stills them
}
// M03 also adds lighting.blobShadow, shading.edgeHighlight, per-family emissive / specularWeight / glazePooling,
// outline.playerOpacity / huePull, camera.sideScroller and the Animation Feel Profile fields (squash, lean,
// locomotion, cutout, idle). Every field is required; completeStylePreset(partial) fills a custom preset from Diorama.

/**
 * Named color slots; recipes and materials reference kebab-case slot ids, never raw hex.
 * Required gameplay slots in every palette: "hero-primary", "hero-accent", "collectible", "hazard",
 * "hazard-stripe", "cream" (see principles.md §3.5).
 */
export interface StylePalette {
  slots: Record<string, Hex>; // e.g. { "felt-grass": "#76C255", "coral": "#FF7B6B", ... }
  ink: Hex;
  shadowTint: Hex;
  aoTint: Hex;
  sky: Hex;
  horizon: Hex;
  bounce: Hex;
}

export interface LightingStyle {
  /**
   * elevationDeg: angle of the direction toward the light above the horizon.
   * azimuthDeg: from the camera's backward direction, positive toward the camera's left (principles.md §4).
   * space: "camera" (default) keeps the angle relative to the camera yaw; "world" locks it to world axes.
   */
  key: {
    color: Hex;
    intensity: number;
    elevationDeg: number;
    azimuthDeg: number;
    space?: "camera" | "world";
  };
  hemisphere: { sky: Hex; ground: Hex; intensity: number };
  ambient: { color: Hex; intensity: number };
  back?: { color: Hex; intensity: number; elevationDeg: number; azimuthDeg: number };
  shadows: {
    enabled: boolean;
    strength: number; // shadowStrength, 0.30–0.65 (tint hue comes from palette.shadowTint)
    minBrightness: number; // 0.45–0.70
    softnessTexels: number; // PCF light.shadow.radius; PCSS light size = 0.5 × this (ultra)
    aoStrength: number; // 0.30–0.80 (tint hue comes from palette.aoTint)
  };
  /** M21 (REN-33): image-based light from the resolved sky; both 0 = the M03 look. */
  environment: {
    intensity: number; // 0–2: mixes the hemisphere light toward the SH probe
    reflection: number; // 0–2: glossy reflection of the environment map (× family specularWeight)
  };
}

export interface ShadingStyle {
  mode: "soft" | "toon"; // the renderer turns this into the uniform toonMix (soft = 0, toon = 1)
  wrap: number; // half-Lambert wrap, 0–0.5
  bands?: { thresholds: number[]; values: number[]; softness: number }; // toon only
  specular?: { threshold: number; softness: number; intensity: number };
  gradient: { top: number; bottom: number; hueShiftDeg: number }; // OKLab L offsets
}

export interface MaterialFamilyStyle {
  roughness: number;
  metalness: number;
  sheen?: { amount: number; roughness: number; lighten: number };
  clearcoat?: { amount: number; roughness: number };
  transmission?: number;
  wrap?: number; // overrides shading.wrap for this family
  microDetail?: { recipe: string; scale: number; strength: number };
  /**
   * M21 (PROC-33): the family's default Texture Bake. `recipe` is discrete (never mixed by a blend);
   * strengths blend; `tileM` (0.05–16) is the sampling scale, so changing it never re-bakes.
   */
  bake: {
    recipe: StyleBakeRecipe | "none"; // stitching, grain, ripples, layerLines, glaze, paintedStrokes, speckle, lumps
    strength: number; // albedo modulation 0–1
    normalStrength: number; // 0–1
    tileM: number;
  };
  wear?: number; // M21 (PROC-34): edge-wear band from Mesh Detail, 0–1; absent = 0
}

export interface OutlineStyle {
  enabled: boolean;
  targets: Array<"characters" | "interactive" | "collectibles" | "hazards" | "environment">;
  widthPx: number; // at 1080p reference height
  opacity: number;
  darken: number; // L multiplier, e.g. 0.45
  chroma: number; // C multiplier, e.g. 1.1
  hueDeg: number; // hue the outline is pulled toward, e.g. 280
  huePull: number; // how far toward hueDeg, 0..1 (0.5 in both presets)
  playerOpacity: number; // opacity for readability.role "player"
}

export interface RimStyle {
  power: number;
  intensity: number;
  color: StyleColor; // Storybook: "rim" (the palette slot), so palette swaps move it
}

export interface PostStyle {
  ao: { enabled: boolean; radius: number; intensity: number };
  bloom: { enabled: boolean; threshold: number; strength: number; radius: number };
  dof:
    | { mode: "off" }
    | {
      mode: "tiltShift"; // Diorama, see diorama.md "Tilt-shift and post FX"
      focus: "screen" | "depth";
      center: number; // focus center, fraction of screen height
      band: number; // sharp band half-height, fraction of screen height
      falloff: number; // fraction of screen height
      maxBlurPx: number; // at 1080p
      highlightBoost: number;
    }
    | {
      mode: "stage"; // Storybook: sharp gameplay plane, blurred foreground and background
      startDepth: number; // meters behind z = 0 where background blur starts
      fullDepth: number; // meters behind z = 0 where it reaches maxBlurPx
      maxBlurPx: number;
      foregroundBlurPx: number;
    };
  grade: {
    saturation: number;
    contrast: number;
    lift: StyleColor; // Storybook: "horizon"
    liftAmount: number;
    gain: StyleColor;
    gainAmount: number;
    temperature: number; // warm shift, Diorama 0.04
  };
  vignette: { intensity: number; smoothness: number; color: StyleColor }; // color = ink, never black
  grain: number; // 0 = off
}

export interface CameraStyle {
  projection: "perspective" | "nearOrtho";
  pitchDeg: number;
  yawDeg: number;
  rollDeg: number; // 0 except during transformation events
  fovDeg: number;
  distance: number;
  lookAhead: number;
  follow: SpringParams;
  // Refinements from M01 (docs/architecture/m01-runtime-api.md §4); Diorama values from diorama.md.
  near: number; // near clip plane, meters (Diorama 1)
  far: number; // far clip plane, meters (Diorama 120)
  deadZone: { width: number; depth: number }; // ground-plane follow dead zone, meters (Diorama 1.0 × 0.6)
  targetHeight: number; // aim point height above the followed Entity, meters (Diorama 0.5)
}

export interface SpringParams {
  stiffness: number;
  damping: number;
  mass: number;
}

export interface AnimationFeel {
  exaggeration: number; // Diorama 0.6, Storybook 1.0
  squashClamp: [number, number]; // e.g. [0.6, 1.4]
  springs: { bouncy: SpringParams; snappy: SpringParams; soft: SpringParams };
  idle: { breathScale: number; breathPeriodS: [number, number]; swayDeg: [number, number] };
  steppingFps: number; // M04 Stop-motion Stepping (ANI-08): 0 = full rate (both presets); 12 = "on twos"
}

export interface LivingStyle {
  faces: boolean;
  blinkIntervalS: [number, number];
  beatBop: { enabled: boolean; squash: number; fallbackBpm: number };
  awakenTags: string[]; // decor with these tags gets faces + beatBop (transformation events)
}

export interface VfxStyle {
  gravityScale: number;
  sizeScale: number;
  countScale: number;
  palette: string[];
}

export interface AudioFeel {
  reverb: { decayS: number; wet: number };
  buses: { music: number; sfx: number; ui: number; ambience: number }; // dB trims
  musicStyle: string; // sequencer style id from audio-style.md, e.g. "cozy-village"
  listener: "target" | "cameraPlane"; // where the Listener sits (M14 §7.2)
  stereoWidth: number; // lateral panning width 0..1
  sfx: {
    pitchSemitones: number; // added to every SFX Preset, -12..12
    roles: Record<SfxRole, string>; // Sound Reference per role: feel.jump -> "sfx.boing"
  };
}

// SfxRole: "jump" | "land" | "footstep" | "pickup" | "bump" | "hurt" | "uiConfirm" | "uiHover"
//   | "uiMove" | "uiBack" | "uiOpen" | "uiClose" (UI sounds, M22; Style Preset v4).
// Audio Feel v2 (M14 §13): Style Preset documents of format 1 migrate, filling the new fields with
// the Diorama values. Blends lerp the numbers; listener, musicStyle and sfx.roles come from the
// heaviest preset. The audio runtime reads the resolved Audio Feel when the style changes.

export interface UiTokens {
  radius: { s: number; m: number; l: number };
  borderWidth: number;
  depth: number;
  fontDisplay: string;
  fontBody: string;
  colors: Record<
    | "panel"
    | "border"
    | "primary"
    | "on-primary"
    | "secondary"
    | "on-secondary"
    | "success"
    | "warning"
    | "danger"
    | "text"
    | "focus",
    Hex
  >; // written as --toy-color-<key>; contrast rules in principles.md §11.1
}

/**
 * Any subset of a preset; used for game tweaks, biomes and transformation events.
 * `palette` may also be a registered palette id ("storybook/twilight"), which expands to that full palette.
 */
export type StyleOverride = DeepPartial<Omit<StylePreset, "palette">> & {
  palette?: string | DeepPartial<StylePalette>;
};
```

Presets are JSON assets (`*.style.json`) registered by id. The shipped presets are
`packages/style/presets/diorama.style.json` and `storybook.style.json`, validated at import against the schema and
the generated `style-preset.schema.json` ([ADR 0039](../adr/0039-style-presets-as-json-assets.md)); the
deep-frozen `dioramaPreset` and `storybookPreset` exports are loaded from them. Both shipped presets carry the same
three-quarter camera numbers (Diorama's) and the same side-scroller numbers (`camera.sideScroller`), so a blend
never swings the camera, and both define the **Shared Palette Slots** (`SHARED_PALETTE_SLOTS`, 28 slot ids, also in
every shipped palette): content that uses only those renders under either preset and every Preset Blend.

## Using presets

A Game's style is a **`StyleSpec`**: a Style Preset id, a full `StylePreset`, or a Preset Blend
`{ blend, overrides? }`.

```ts
import { createGame } from "@toyart/engine";

const game = createGame({
  style: {
    blend: { diorama: 0.7, storybook: 0.3 }, // weights are normalized
    overrides: { post: { grain: 0 }, palette: "storybook/twilight" }, // palette may be a palette id
  },
});

game.style.set("storybook"); // at once
game.style.transition({ blend: { diorama: 1 } }, { durationS: 2, ease: "easeInOutSine" }); // Style Transition
game.style.registry.registerLayer("cave", { lighting: { key: { intensity: 1.2 } } }); // a named override
const cave = game.style.push("cave", { blendIn: { durationS: 0.8 } }); // a Style Layer
cave.release({ blendOut: { durationS: 0.8 } });
```

A Level may set `style` (and `styleTransition`); a `styleZone` Component blends a registered override or a Style
Preset around a volume while the Entity marked `styleAnchor` (the Player Character) is inside. URLs accept
`?style=storybook` or `?style=diorama:0.5,storybook:0.5`.

### Lighting Moods (M21)

A Style Preset carries named **Lighting Moods** (`moods`) and the active one (`mood`). A Mood may
override only `MOOD_SECTIONS`: `lighting`, `sky`, `fog`, `shafts`, `post.grade`, `post.bloom` and the
palette keys `sky`, `horizon`, `bounce`, `shadowTint`, `aoTint` (anything else is TAE4015). The
shipped presets' own values are their default Mood (`warm-afternoon`, `soft-daylight`), which
overrides nothing; their other Moods are in [diorama.md](diorama.md#lighting-moods-m21-sty-14) and
[storybook.md](storybook.md#lighting-moods-m21-sty-14). Any override may name a Mood:

```ts
// A Level: "style": { "blend": { "diorama": 1 }, "overrides": { "mood": "misty-morning" } }
game.style.push({ mood: "bright-noon" }, { blendIn: { durationS: 2 } }); // fade to another Mood
game.style.registry.registerLayer("glade-mist", { mood: "misty-morning", fog: { far: 60 } }); // for a Style Zone
```

An override's Mood comes from the heaviest base preset that defines it, and the override's own
fields win over the Mood's. A Mood no contributing preset defines is TAE4016. Style Presets of
version 2 migrate to 3 with an empty `default` Mood, `shafts.strength` 0, environment light 0 and
`fog.skyAmount` 0, so they look as before.

## Runtime blending and overrides

At runtime the resolved style is computed from a **style stack**:

```
resolved = base preset  ⊕  static overrides  ⊕  layer 1 (weight w1)  ⊕  layer 2 (weight w2) …
```

| Concept      | Rule                                                                                                                                                                   |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Base         | The `StyleSpec`: one Style Preset, or a Preset Blend (normalized weighted mean of presets) plus static overrides; a Style Transition lerps the old base to the new one |
| Layer        | A Style Layer `{ id, override, weight: 0..1, priority }` (`game.style.push`); higher priority applies later; accessibility layers use priority 1000                    |
| Animate      | `game.style.push(override, { blendIn: { durationS, ease } })` returns a handle with `setWeight` and `release({ blendOut })`                                            |
| Biomes/zones | Style Zones: layers whose weight rises from 0 at the zone border to `weight` at `falloff` (default 8 m) inside                                                         |
| Events       | World transformation events ([storybook.md](storybook.md#world-transformation-events)) are timed layers.                                                               |
| Evaluation   | `style.evaluate` runs in `postTick`: transitions and fades count Ticks, so style is deterministic and replays; render interpolates between the last two Ticks          |

Blend rules per value type (shared by `mixPresets` and the style stack):

| Value type                       | Blend                                                                                                                                                                                                                                                                   |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Colors (`Hex`)                   | Lerp in OKLab, convert back to sRGB hex                                                                                                                                                                                                                                 |
| Scalars                          | Linear lerp                                                                                                                                                                                                                                                             |
| Angles (`*Deg`)                  | Shortest-path lerp                                                                                                                                                                                                                                                      |
| Ranges (`[min, max]`)            | Lerp each end                                                                                                                                                                                                                                                           |
| Render-facing booleans and enums | Become 0..1 weights that fade, never a switch at 0.5: `shading.mode` (`toonMix`), `outline.enabled` and each `outline.targets` member, `post.ao.enabled`, `post.bloom.enabled`, `post.dof.mode` and `focus` (one-hot), `lighting.shadows.enabled`, `lighting.key.space` |
| Variant branches                 | `post.dof.tiltShift.*` and `post.dof.stage.*` blend only among contributors that have that branch                                                                                                                                                                       |
| Strings, ids                     | Discrete (fonts, music style, recipe ids including `materials[family].bake.recipe`, `vfx.palette`, `mood`): the heaviest contributor wins; a layer only at weight ≥ 0.5                                                                                                 |
| `camera.projection`              | Cannot blend (the camera type is part of the renderer's cache key): only `style.set` or an instant Level style changes it (TAE4012)                                                                                                                                     |
| Style Colors                     | Resolved per contributor against its own palette; a contribution that changes the palette moves the Style Colors below it too                                                                                                                                           |
| Lighting Moods (M21)             | Expanded per contributor before blending (`expandMood`), so a Mood's values blend by the rules above and a Style Zone cross-fades from one Mood to another; the `mood` id itself is discrete (`game.style.preset.mood`, a label only)                                   |
| Counts                           | Lerp then round                                                                                                                                                                                                                                                         |
| Palette slots                    | Per slot; slots missing in the override keep the base value                                                                                                                                                                                                             |

## Quality presets

Quality changes cost, never the art direction: the same palette, shapes and animation feel at every level.

| Setting                                                                        | Low (touch default)                                            | Medium                             | High (desktop default)                                 | Ultra (opt-in, M21)        |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------ | -------------------------- |
| Pixel ratio cap                                                                | 1.0                                                            | 1.5                                | 2.0                                                    | 2.0                        |
| Anti-aliasing                                                                  | FXAA                                                           | MSAA 4× (WebGPU) / SMAA (WebGL2)   | MSAA 4× (SMAA where the scene pass cannot multisample) | as high                    |
| Shadows                                                                        | blob shadows only (+ key-light shading)                        | 1024 map, PCF                      | 2048 map, PCF                                          | 2048 map per cascade, PCSS |
| Shadow cascades (`shadowCascades`; follow, orbit, free and Open World rigs)    | —                                                              | 2                                  | 2                                                      | 2                          |
| Far cascade smallest caster (`shadowFarCasterTexels`, diameter in texels, M23) | —                                                              | 6                                  | 8                                                      | 6                          |
| Screen-space contact shadows (`contactShadows`)                                | off                                                            | off                                | off                                                    | on                         |
| Ambient occlusion                                                              | off                                                            | GTAO half-res, 8 samples           | GTAO half-res, 16 samples                              | GTAO full-res, 16 samples  |
| Bloom                                                                          | off                                                            | quarter resolution                 | half resolution                                        | half resolution            |
| Tilt-shift / DoF                                                               | lite: 1/4-res 5-tap blur mixed by mask                         | 3 blur levels, 9-sample kernels    | 3 blur levels, 13-sample kernels                       | as high                    |
| Environment ink (edge pass)                                                    | off                                                            | off                                | on (weighted by the preset)                            | on                         |
| Outlines                                                                       | inverted hulls for player, collectibles, hazards               | inverted hulls, all preset targets | inverted hulls, all preset targets                     | as high                    |
| Materials                                                                      | lite class: no sheen/clearcoat terms, albedo-only micro detail | full toy material                  | full toy material                                      | full toy material          |
| Environment map (`environmentMapSize`, `environmentReflections`)               | 64 px, one fixed roughness                                     | 128 px, full                       | 256 px, full                                           | 256 px, full               |
| Light shafts (`lightShafts`, `godRayResolution`)                               | Shaft Cards                                                    | Shaft Cards                        | god rays, 0.5                                          | god rays, 1                |
| Point / spot lights                                                            | 1 / 0                                                          | 4 / 1                              | 8 / 2                                                  | 8 / 2                      |
| Sky cloud octaves                                                              | 1                                                              | 2                                  | 3                                                      | 3                          |
| Particle count multiplier / capacity                                           | 0.5 / 1024                                                     | 0.75 / 2048                        | 1.0 / 4096                                             | 1.0 / 4096                 |
| Grass tufts                                                                    | 1/6 (2 per m²)                                                 | 0.5 (6 per m²)                     | 1.0 (12 per m²)                                        | 1.0 (12 per m²)            |
| Grass Field blades (`grassBlades`, `grassBladeRangeM`)                         | 20 000 within 18 m                                             | 60 000 within 28 m                 | 150 000 within 40 m                                    | 300 000 within 55 m        |
| Texture Bakes (`textureBakeSize`, `textureBakeGpuBytes`)                       | 256 px, 16 MiB                                                 | 512 px, 32 MiB                     | 512 px, 48 MiB                                         | 1024 px, 96 MiB            |
| Impostors (`impostorDistanceM`, `impostorViewSize`)                            | beyond 20 m, 64 px cells                                       | 28 m, 96 px                        | 35 m, 128 px                                           | 50 m, 192 px               |
| Toy Figures (`figureDetail`, `figureTriangles`)                                | 0, 1 500                                                       | 1, 2 500                           | 2, 4 000                                               | 3, 6 000                   |
| Pipeline budget after warm-up (`pipelineBudget`)                               | 64                                                             | 96                                 | 128                                                    | 160                        |
| Generated decor (`decorDensity`)                                               | 0.25                                                           | 0.6                                | 1.0                                                    | 1.0                        |
| Decor draw distance                                                            | 0.6                                                            | 0.8                                | 1.0                                                    | 1.25                       |
| KTX2 top mips skipped (`textureMipSkip`)                                       | 1 (textures ≥ 512 px)                                          | 0                                  | 0                                                      | 0                          |
| Mesh LOD bias (`meshLodBias`)                                                  | +1 (one level coarser)                                         | 0                                  | 0                                                      | 0                          |
| Animation LOD distances (`animationLodScale`)                                  | × 0.5                                                          | × 0.75                             | × 1.0                                                  | × 1.25                     |
| Open World rings (`openWorldRings`)                                            | render 2, low detail 4                                         | render 3, low detail 6             | render 3, low detail 6                                 | render 3, low detail 6     |

Exact values: [m03-runtime-api.md §8.4](../architecture/m03-runtime-api.md); generated decor density:
[m11-runtime-api.md §11.4](../architecture/m11-runtime-api.md) (scatter instances are thinned by rank, so a switch
changes instance counts only). A Quality Preset switch is the only thing
that rebuilds shaders ([ADR 0035](../adr/0035-quality-presets-are-the-only-rebuild-trigger.md)). Not in M03: Storybook
scroll-factor parallax cards on `low`, water transmission and caustics (M13), spatial audio voices (M14).

Never switched off by quality, because they carry readability: rim, colored shadows and the shadow floor, contact
(blob) shadows, the hull outlines on the player, collectibles and hazards (principles §3.5), the tilt-shift look (lite
on low), grading, vignette, grain, the sky gradient and fog. Since M21 also the Lighting Mood, the environment light
(a smaller map and one roughness level on `low`, never off), the haze, the shafts (Shaft Cards below `high`), the Texture
Bakes (smaller, never dropped: an over-budget Level halves its largest bakes, TAE2024), Mesh Detail and the Grass Field
(thinner, never removed) ([look-targets.md](look-targets.md#rules-for-every-look-target)).

The M21 rows ([m21-runtime-api.md §3.2](../architecture/m21-runtime-api.md#32-new-qualitysettings-fields-and-the-ultra-row))
are the cost of the visual fidelity work; every number is TUNED against the Look Targets, and `grassBlades` and
`pipelineBudget` equal `limits.grassBlades` and `limits.pipelines` of `tools/perf/budgets.json`. `ultra` is never the
start Quality and never the target of Adaptive Quality's step up (`AUTO_QUALITY_LEVELS`); Players opt in, and Adaptive
Quality steps down from it to `high` ([ADR 0129](../adr/0129-ultra-quality-and-smaa-without-taa.md)). No temporal
anti-aliasing ships on any level.

The M18 rows are asset and simulation cost, not look: `textureMipSkip` drops the top KTX2 mip level of textures of
512 px and more when they load, `meshLodBias` draws the next coarser mesh LOD (and generated meshes one detail level
lower), `animationLodScale` scales the distances at which skinned models are sampled every second or fourth Frame, and
`openWorldRings` sets the Streaming Rings an Open World client requests. Texture and audio choices happen at load time,
so a Quality switch affects only what loads afterwards; on `low` audio also plays the lowest-bitrate file the Asset
Manifest lists ([m18-runtime-api.md §10–§11](../architecture/m18-runtime-api.md)).

`auto` picks the start level from the Capability Report: `low` with a coarse pointer or at most 4 GB of device memory,
`medium` when the renderer runs WebGL2 on a fine pointer, else `high`. While it runs, Dynamic Resolution lowers the
render resolution first (0.5 to the Player's `resolutionScale`, which never rebuilds), and Adaptive Quality steps the
level down only when that sits at its floor and Frames stay over 1.25 × the frame budget for 3 s; it steps up at most
once per Game, only with GPU timing headroom ([ADR 0119](../adr/0119-adaptive-quality-resolution-first-then-quality-steps.md)).
Neither ever changes a Style Vector value. URLs accept `?quality=low|medium|high|ultra|auto`.

## Accessibility layers

Accessibility settings that change style values are Style Layers in the accessibility band (priority 1000), so they
work with every preset, mix and event. Settings that change rendering cost or the UI, not style values, drive engine
knobs directly (`renderer.accessibility`, the UI Theme;
[ADR 0121](../adr/0121-accessibility-settings-drive-engine-knobs.md)). The Player's guide is
[accessibility.md](../accessibility.md).

| Layer id                   | Setting (Local Settings)                                                                                      | Override                                                                                                                                                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `reduceMotion`             | "Reduce motion" (`accessibility.reduceMotion` `system`/`on`/`off`; `system` follows `prefers-reduced-motion`) | `animation.motionScale` 0.5 (squash, lean, bob, sway), `camera.shakeScale` 0, `camera.rollDeg` 0; the applier also halves depth-of-field blur and camera follow lag (`renderer.accessibility`)                         |
| `colorVision.protanopia`   | "Colour vision" (`accessibility.colorVision`)                                                                 | the Signal Slots (palette `hero-primary`, `hero-accent`, `collectible`, `hazard`, `hazard-stripe`; UI `success`, `warning`, `danger`, `primary`, `secondary`, plus `on-primary` and `on-secondary`) with one fixed set |
| `colorVision.deuteranopia` | "Colour vision"                                                                                               | as above, the deuteranopia set                                                                                                                                                                                         |
| `colorVision.tritanopia`   | "Colour vision"                                                                                               | as above, the tritanopia set                                                                                                                                                                                           |

The `colorVision.<mode>` layers change only the Signal Slots; the rest of the palette, and so the look, stays as
authored (no full-frame filter). Both shipped presets share each set, and the four Player Colours switch with the mode
in the UI Theme. The layer data loads on first use; a Game that pushes the layers itself registers them with
`registerColorVisionLayers(registry)`. `checkStylePreset` simulates protanopia, deuteranopia and tritanopia (Machado
2009) on the preset and on each mode's layer over it: palette signal slots must stay at OKLab ΔE ≥ 0.10 from each other
and ≥ 0.08 from the ground slots (`felt-grass`, `wood`, `sand-path`, `cream`, `soil`), UI colours ≥ 0.10 from each
other (TAE4014). Every Signal Slot also carries a non-colour cue (shape, pattern, icon or number).

Engine knobs instead of layers:

| Setting                              | Effect                                                                                                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| "High contrast" (`highContrast`)     | UI Theme high-contrast token set; hull outlines of every gameplay role (all but `environment`) × 2 width at full opacity (Paper Cutout hulls excluded) |
| "Reduce flashing" (`reduceFlashing`) | Screen Flash intensity × 0.5 and bloom × 0.5; the 3-per-second Flash Limiter and the Luminance Guard are always on                                     |
| "Text size" (`textScale`)            | `--toy-text-scale` 1–2 on every Overlay root                                                                                                           |
| "Readable font" (`readableFont`)     | Since M05 a UI Theme switch (see [UI Theme](#ui-theme-m05)): both font variables become `--toy-font-readable`                                          |

The M03 `colorAssist` and `reduceFlash` layers of the original plan were not built: High Contrast and Reduce
flashing replace them as knobs, because outline width and flash strength are not Style Vector values.

Reduce motion also sets `data-toy-reduce-motion="true"` on every Overlay root, where the base CSS replaces UI scale
and bounce with 120 ms opacity fades (M05).

## UI Theme (M05)

The **UI Theme** is the set of `--toy-*` CSS custom properties on each Game's Overlay root. `@toyart/ui` writes it in
`ui.flush` (postRender, once per Frame), so menus, HUD and dialogs follow the art style and a Diorama ↔ Storybook
switch or Style Transition re-themes the UI live. Binding API: [m05-runtime-api.md](../architecture/m05-runtime-api.md)
§6; the names are listed in `UI_THEME_VARIABLES`, and `themeVariables(tokens)` computes them for any `UiTokens`.

| Variables                                                                                     | Source                                                                                                                        |
| --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `--toy-color-<key>` for the eleven `ui.colors` keys                                           | Style Vector `ui.colors.*` (OKLab), interpolated between the last two Ticks by `time.alpha`, written as `#rrggbb`             |
| `--toy-radius-s/m/l`, `--toy-border-width`, `--toy-depth`                                     | Style Vector `ui.radius.*`, `ui.borderWidth`, `ui.depth` (px, rounded to 0.5)                                                 |
| `--toy-font-display`, `--toy-font-body`                                                       | The materialized preset's `ui.fontDisplay` / `ui.fontBody` (discrete: the heaviest contributor wins)                          |
| `--toy-color-<key>-depth` for `panel`, `primary`, `secondary`, `success`, `warning`, `danger` | Derived: OKLCH lightness −0.12 with the hue kept and chroma reduced until inside sRGB (gamut mapping, never channel clipping) |
| `--toy-color-on-danger`, `--toy-color-on-success`, `--toy-color-on-warning`                   | Derived: whichever of `text` and `panel` has the higher WCAG contrast on that fill (ties: `text`)                             |
| `--toy-shadow-soft`                                                                           | Derived: `0 8px 20px rgb(<text> / 0.18)`, ink-tinted, never black                                                             |
| `--toy-glyph-bg`, `--toy-glyph-accent`                                                        | Derived: `panel` and `primary`, for Glyph keycaps and face-button dots                                                        |
| `--toy-letter-spacing`, `--toy-text-boost`                                                    | `normal` / `0px`; `0.02em` / `2px` with the readable font                                                                     |

Static tokens (`--toy-font-readable`, `--toy-text-min`, `--toy-touch-min`, `--toy-gutter`, `--toy-safe-*`,
`--toy-fade`) live in the base CSS; [principles.md §11.1](principles.md#111-tokens-css-custom-properties-written-by-the-style-system)
lists every token with its default.

- **Write rule.** Each variable string is computed in the evaluate pass and written with `style.setProperty` only
  when it differs from the last written value. A still style writes nothing; a Style Transition writes each changing
  variable once per Frame. Colour strings are cached per variable, so a steady value allocates nothing.
- **Pinning.** `ui.theme.setSource("storybook")` pins the UI Theme to one Style Preset whatever the world shows;
  `"style"` (the default) follows the evaluated Style Vector. The Player's choice is stored in Local Settings
  (`theme`); an unknown preset name falls back to `"style"` with TAE9020.
- **Readable font.** `ui.theme.readableFont` (Local Settings `accessibility.readableFont`) swaps both font variables
  for `--toy-font-readable`, widens letter spacing to 0.02em and raises `--toy-text-min` by 2 px, so the toggle is
  visible even before the font files ship (M16).
- **Contrast is tested.** For both shipped presets `theme_variables_test.ts` asserts border on panel ≥ 3:1, every
  button label token on its fill ≥ 3:1 (labels are bold ≥ 20 px, i.e. large text), `text` on `panel` ≥ 4.5:1, every
  depth colour inside sRGB, and that the depth hexes in [diorama.md](diorama.md) and [storybook.md](storybook.md) agree
  with the derived values (OKLab ΔE ≤ 0.02).

## Mobile considerations

- Default to **Low** quality on touch devices; allow Medium on capable tablets via `auto`.
- Keep the look by moving cost into authoring: vertex-color gradients and vertex AO, albedo-only micro detail and
  blob shadows; these carry the toy feel without post FX.
- Thermal and battery: the Frame Rate Cap `auto` runs `low` on a coarse pointer at 30 fps, paused or unfocused Games
  at most 30 fps, and Dynamic Resolution sheds pixels before Adaptive Quality drops a level; animation timings are
  time-based, not frame-based, so feel is unchanged ([mobile.md](../mobile.md)).
- Touch UI uses `--toy-touch-min` 48px targets and larger text (`--toy-text-min` 18px); controls live in HTML overlay
  slots, never in the canvas.
- Diorama on portrait screens: increase camera distance so ≥ 12 m of ground width is visible; Storybook on portrait:
  force landscape or reduce FOV look-ahead to 1.5 m.
