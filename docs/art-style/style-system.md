# Style System (how the look maps onto the engine)

The style is **data**. A `StylePreset` is a plain, serializable object (JSON-compatible, sRGB hex colors, degrees for
angles) that describes everything in [principles.md](principles.md): palette, lighting, shading, materials, outlines,
rim, post FX, camera feel, animation feel, VFX, audio feel and UI tokens. Packages read the **resolved** style and apply
it; nothing else hard-codes look values.

> Status: this is the design contract for `@toyart/style`. The type below is a sketch to implement against; field names
> may be refined in the implementing milestone, but the structure and ownership rules hold.

## Package ownership

`@toyart/style` owns the data types, the two shipped presets, mixing and runtime blending. It depends only on
`@toyart/core`. Other packages consume the resolved style; they never import each other's style code.

| Style section    | Defined in      | Applied by                                           | What it drives                                                  |
| ---------------- | --------------- | ---------------------------------------------------- | --------------------------------------------------------------- |
| `palette`        | `@toyart/style` | `render`, `procgen`, `ui`                            | Material colors, recipe color slots, CSS variables              |
| `lighting`       | `@toyart/style` | `@toyart/render`                                     | Key/hemisphere/ambient lights, shadow settings, shadow/AO tint  |
| `shading`        | `@toyart/style` | `@toyart/render`                                     | `soft` vs `toon` node materials, ramp bands, wrap               |
| `materials`      | `@toyart/style` | `@toyart/render` (+ `assets` importer)               | Per-family PBR ranges, micro-detail recipes                     |
| `outline`, `rim` | `@toyart/style` | `@toyart/render`                                     | Inverted hull, fresnel rim                                      |
| `post`           | `@toyart/style` | `@toyart/render`                                     | AO, bloom, DoF/tilt-shift, grade, vignette, grain, AA           |
| `camera`         | `@toyart/style` | `@toyart/render` camera rigs                         | Pitch, FOV, distance, follow springs, look-ahead                |
| `animation`      | `@toyart/style` | `@toyart/animation`                                  | Exaggeration multiplier, squash clamps, springs, idle life      |
| `living`         | `@toyart/style` | `@toyart/animation` (+ `audio` beat events)          | Faces, blinking, beat bop groups                                |
| `vfx`            | `@toyart/style` | `@toyart/render` particles, `@toyart/procgen` shapes | Particle presets, gravity scale, palette mapping                |
| `audio`          | `@toyart/style` | `@toyart/audio`, `@toyart/procgen`                   | Reverb, bus levels, SFX family defaults, music mood/style rules |
| `ui`             | `@toyart/style` | `@toyart/ui`                                         | `--toy-*` CSS custom properties on the overlay root             |

The style lives in the ECS world as a **resource** (singleton), not a component, because it is global. Per-entity
deviations use a small `styleOverride` component (e.g. `{ family: "ceramic", tint: "coral", rim: 0.6 }`), still plain
serializable data.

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
  | "emissive";

/** A complete, serializable look. Every field has a default in the shipped presets. */
export interface StylePreset {
  id: string; // "diorama", "storybook" or a custom id
  version: 1; // bump on breaking changes to the shape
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
}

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
    softnessTexels: number; // PCF light.shadow.radius
    aoStrength: number; // 0.30–0.80 (tint hue comes from palette.aoTint)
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
}

export interface OutlineStyle {
  enabled: boolean;
  targets: Array<"characters" | "interactive" | "collectibles" | "hazards" | "environment">;
  widthPx: number; // at 1080p reference height
  opacity: number;
  darken: number; // L multiplier, e.g. 0.45
  chroma: number; // C multiplier, e.g. 1.1
  hueDeg: number; // hue the outline is pulled toward, e.g. 280
}

export interface RimStyle {
  power: number;
  intensity: number;
  color: Hex;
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
    lift: Hex;
    liftAmount: number;
    gain: Hex;
    gainAmount: number;
  };
  vignette: { intensity: number; smoothness: number; color: Hex }; // color = ink, never black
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
}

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

Presets are stored as JSON assets (`*.style.json`) and registered by id. The shipped presets live in
`packages/style/src/presets/diorama.ts` and `storybook.ts` (typed objects, exportable to JSON).

## Using presets (API sketch)

```ts
import { createGame } from "@toyart/engine";

const game = createGame({
  style: "diorama", // shipped preset id
  styleOverrides: [{ post: { grain: 0 } }], // static tweaks applied on top
});

// Mix the two presets statically: Diorama camera and post, Storybook shading and living props.
const hybrid = mixPresets(dioramaPreset, storybookPreset, {
  default: 0, // 0 = all from the first preset
  sections: { shading: 1, living: 1, vfx: 0.5 }, // per-section weights
});
```

## Runtime blending and overrides

At runtime the resolved style is computed from a **style stack**:

```
resolved = base preset  ⊕  static overrides  ⊕  layer 1 (weight w1)  ⊕  layer 2 (weight w2) …
```

| Concept      | Rule                                                                                                                       |
| ------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Base         | One full `StylePreset` (or the result of `mixPresets`).                                                                    |
| Layer        | `{ id, override: StyleOverride, weight: 0..1, priority }`; higher priority applies later.                                  |
| Animate      | `game.style.push(override, { blendIn: { durationS, ease } })` returns a handle with `release({ blendOut })`.               |
| Biomes/zones | Layers with weight driven by distance to a zone border (e.g. 8 m blend width).                                             |
| Events       | World transformation events ([storybook.md](storybook.md#world-transformation-events)) are timed layers.                   |
| Recompute    | Only when a weight or override changes; consumers subscribe to changed sections (no per-frame diff of unchanged sections). |

Blend rules per value type (shared by `mixPresets` and the style stack):

| Value type            | Blend                                                                                                                                     |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Colors (`Hex`)        | Lerp in OKLab, convert back to sRGB hex                                                                                                   |
| Scalars               | Linear lerp                                                                                                                               |
| Angles (`*Deg`)       | Shortest-path lerp                                                                                                                        |
| Ranges (`[min, max]`) | Lerp each end                                                                                                                             |
| Booleans, enums, ids  | Switch at weight ≥ 0.5. Exception: `shading.mode` blends smoothly because the renderer maps it to the `toonMix` uniform (soft 0 → toon 1) |
| Counts                | Lerp then round                                                                                                                           |
| Palette slots         | Per slot; slots missing in the override keep the base value                                                                               |

## Quality presets

Quality changes cost, never the art direction: the same palette, shapes and animation feel at every level.

| Setting                     | Low (mobile default)                                           | Medium                        | High (desktop default)      |
| --------------------------- | -------------------------------------------------------------- | ----------------------------- | --------------------------- |
| Pixel ratio cap             | 1.0                                                            | 1.5                           | 2.0                         |
| Anti-aliasing               | FXAA                                                           | MSAA 4× (WebGPU) / FXAA       | MSAA 4×                     |
| Shadows                     | blob shadows only (+ key-light shading)                        | 1024 map, PCF radius 3        | 2048 map, PCF radius 3      |
| Ambient occlusion           | off (vertex AO only)                                           | GTAO half-res                 | GTAO half-res, more samples |
| Bloom                       | off                                                            | on, half-res                  | on                          |
| Tilt-shift / DoF            | lite: 1/4-res 5-tap blur mixed by mask                         | 9 samples                     | 13 samples                  |
| Outlines                    | preset targets limited to player, collectibles, hazards        | all preset targets            | all preset targets          |
| Micro-detail nodes          | albedo-only (no normal perturbation)                           | on                            | on                          |
| Grass tufts / decor scatter | 25 %                                                           | 50 %                          | 100 %                       |
| Particle count multiplier   | 0.5                                                            | 0.75                          | 1.0                         |
| Parallax layers (Storybook) | L1–L3 3D, L4–L6 scroll-factor cards                            | L1–L4 3D                      | all 3D + background blur    |
| Water                       | no transmission, fake depth color                              | transmission off, depth color | transmission + caustics     |
| Max point lights            | 1                                                              | 4                             | 8                           |
| Materials                   | `MeshStandardNodeMaterial` (no sheen/clearcoat; rim stands in) | `MeshPhysicalNodeMaterial`    | `MeshPhysicalNodeMaterial`  |
| Spatial audio               | equal-power panning, 12 voices                                 | HRTF, 16 voices               | HRTF, 24 voices             |

Never switched off by quality, because they carry readability: rim, colored shadows, contact (blob) shadows, the
mandatory outlines of principles §3.5 and the tilt-shift look (lite on low).

`auto` picks a level at startup from a short GPU benchmark (target frame time 16.7 ms) and steps down one level if
the average frame time exceeds 20 ms for 3 s.

## Accessibility layers

Accessibility settings are ordinary style layers with high priority, so they work with every preset, mix and event:

| Layer id       | Setting                                                 | Override                                                                                                                   |
| -------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `colorAssist`  | "Color assist"                                          | outlines on `characters`, `interactive`, `collectibles`, `hazards` at 2 px, opacity 1.0; hazard stripes at double contrast |
| `reduceFlash`  | "Reduce flashing"                                       | transformation-event flashes become a ring wipe; bloom strength × 0.5                                                      |
| `reduceMotion` | "Reduce motion" (also on with `prefers-reduced-motion`) | camera roll clamped to ±15°, screen shake × 0, idle sway × 0.5, UI bounces become fades                                    |
| `readableFont` | "Readable font"                                         | `ui.fontBody` and `ui.fontDisplay` become Atkinson Hyperlegible                                                            |

## Mobile considerations

- Default to **Low** quality on touch devices; allow Medium on capable tablets via `auto`.
- Keep the look by moving cost into authoring: vertex-color gradients and vertex AO, albedo-only micro detail and
  blob shadows; these carry the toy feel without post FX.
- Thermal: cap at 30 fps when the battery is low or after sustained frame drops; animation timings are time-based, not
  frame-based, so feel is unchanged.
- Touch UI uses `--toy-touch-min` 48px targets and larger text (`--toy-text-min` 18px); controls live in HTML overlay
  slots, never in the canvas.
- Diorama on portrait screens: increase camera distance so ≥ 12 m of ground width is visible; Storybook on portrait:
  force landscape or reduce FOV look-ahead to 1.5 m.
