/**
 * The Style Preset schema in core `field.*` terms (STY-01). It drives validation and, later, the
 * editor's style inspector.
 *
 * The schema is declared with `satisfies Fields` (never annotated `: Fields`, which would erase its
 * literal type). {@link StylePresetSchemaMatchesType} proves at compile time that
 * `FieldsData<typeof stylePresetFields>` equals `StylePreset` exactly, so the type and the schema
 * can never drift apart.
 *
 * Ranges are hard limits (values outside them make no sense to the renderer). The narrower art
 * direction ranges in docs/art-style/*.md are guidance, not validation.
 *
 * @module
 */

import { field, type Fields, type FieldsData } from "@toyart/core";
import { MATERIAL_FAMILIES, type StylePreset } from "./style_preset.ts";

/** A 0..1 fraction. */
function ratio(doc: string, max = 1) {
  return field.number({ min: 0, max, unit: "ratio", doc });
}

/** A light or effect intensity (physically based light units, 0..20). */
function intensity(doc: string) {
  return field.number({ min: 0, max: 20, doc });
}

/** A damped spring (stiffness, damping, mass). */
function spring(doc: string) {
  return field.object({
    stiffness: field.number({ min: 0, max: 10_000, doc: "Spring stiffness (force per meter)." }),
    damping: field.number({ min: 0, max: 1_000, doc: "Damping (force per m/s)." }),
    mass: field.number({ default: 1, min: 0.001, max: 1_000, unit: "kg", doc: "Mass." }),
  }, { doc });
}

const paletteFields = {
  slots: field.record(field.hex({ doc: "Slot color." }), {
    doc:
      'Named color slots (kebab-case ids, e.g. "felt-grass"); recipes and levels reference these.',
  }),
  ink: field.hex({ doc: "Darkest value: eyes, outline base, text." }),
  shadowTint: field.hex({ doc: "Hue that shadows are pulled toward." }),
  aoTint: field.hex({ doc: "Hue that ambient occlusion is pulled toward." }),
  sky: field.hex({ doc: "Hemisphere sky, rim tint, background clear color." }),
  horizon: field.hex({ doc: "Distance haze color." }),
  bounce: field.hex({ doc: "Hemisphere ground (warm bounce) color." }),
} satisfies Fields;

const lightingFields = {
  key: field.object({
    color: field.hex({ doc: "Key light color." }),
    intensity: intensity("Key light intensity."),
    elevationDeg: field.number({
      min: 0,
      max: 90,
      unit: "deg",
      doc: "Angle of the direction toward the light above the horizon.",
    }),
    azimuthDeg: field.number({
      min: -180,
      max: 180,
      unit: "deg",
      doc: "From the camera's backward direction, positive toward the camera's left.",
    }),
    space: field.optional(
      field.enum(["camera", "world"], {
        doc: '"camera" (default) keeps the angle relative to the camera yaw; "world" locks it.',
      }),
    ),
  }, { doc: "Directional key light (sun or lamp); casts shadows." }),
  hemisphere: field.object({
    sky: field.hex({ doc: "Sky color." }),
    ground: field.hex({ doc: "Ground (bounce) color." }),
    intensity: intensity("Hemisphere fill intensity."),
  }, { doc: "Hemisphere fill light." }),
  ambient: field.object({
    color: field.hex({ doc: "Ambient floor color." }),
    intensity: intensity("Ambient floor intensity."),
  }, { doc: "Ambient floor so no surface goes below the minimum brightness." }),
  back: field.optional(field.object({
    color: field.hex({ doc: "Back light color." }),
    intensity: intensity("Back light intensity."),
    elevationDeg: field.number({ min: 0, max: 90, unit: "deg", doc: "Elevation." }),
    azimuthDeg: field.number({ min: -180, max: 180, unit: "deg", doc: "Azimuth." }),
  }, { doc: "Optional back light." })),
  shadows: field.object({
    enabled: field.boolean({ doc: "Shadow maps on or off." }),
    strength: ratio("Shadow strength; the tint hue comes from palette.shadowTint."),
    minBrightness: ratio("Brightness floor in shadowed and unlit areas."),
    softnessTexels: field.number({
      min: 0,
      max: 16,
      unit: "px",
      doc: "PCF penumbra radius (light.shadow.radius).",
    }),
    aoStrength: ratio("Ambient occlusion strength; the tint hue comes from palette.aoTint."),
  }, { doc: "Shadow settings." }),
} satisfies Fields;

const shadingFields = {
  mode: field.enum(["soft", "toon"], {
    doc: "Diffuse model; the renderer maps it to the toonMix uniform (soft 0, toon 1).",
  }),
  wrap: ratio("Half-Lambert wrap (fake subsurface softness).", 0.5),
  bands: field.optional(field.object({
    thresholds: field.list(ratio("Band threshold on the wrapped N·L."), {
      maxLength: 4,
      doc: "Ascending band thresholds; one fewer than values.",
    }),
    values: field.list(ratio("Band brightness."), {
      maxLength: 5,
      doc: "Brightness of each band (2..5 bands).",
    }),
    softness: ratio("Smoothstep width between bands."),
  }, { doc: 'Toon band ramp; required when mode is "toon".' })),
  specular: field.optional(field.object({
    threshold: ratio("Specular blob threshold."),
    softness: ratio("Specular blob edge softness."),
    intensity: ratio("Specular blob intensity.", 2),
  }, { doc: "Toon specular blob." })),
  gradient: field.object({
    top: field.number({ min: -1, max: 1, doc: "OKLab L offset at the top of an object." }),
    bottom: field.number({ min: -1, max: 1, doc: "OKLab L offset at the bottom of an object." }),
    hueShiftDeg: field.number({
      min: -180,
      max: 180,
      unit: "deg",
      doc: "Bottom hue shift toward the shadow tint hue.",
    }),
  }, { doc: "Vertical surface gradient (principles.md §6)." }),
} satisfies Fields;

const materialFamilyFields = {
  roughness: ratio("PBR roughness."),
  metalness: ratio("PBR metalness (0 unless painted metal)."),
  sheen: field.optional(field.object({
    amount: ratio("Sheen amount."),
    roughness: ratio("Sheen roughness."),
    lighten: ratio("How much lighter than the base color the sheen is (OKLab L fraction)."),
  }, { doc: "Velvety grazing-angle glow." })),
  clearcoat: field.optional(field.object({
    amount: ratio("Clearcoat amount."),
    roughness: ratio("Clearcoat roughness."),
  }, { doc: "Glossy top layer." })),
  transmission: field.optional(ratio("Transmission (gel water).")),
  wrap: field.optional(ratio("Overrides shading.wrap for this family.", 0.5)),
  microDetail: field.optional(field.object({
    recipe: field.string({ maxLength: 64, doc: "Micro-detail recipe id (principles.md §5.1)." }),
    scale: field.number({ min: 0, max: 10, unit: "m", doc: "Feature size in world meters." }),
    strength: ratio("Normal or albedo perturbation strength."),
  }, { doc: "Procedural micro detail." })),
} satisfies Fields;

const outlineTargets = [
  "characters",
  "interactive",
  "collectibles",
  "hazards",
  "environment",
] as const;

const outlineFields = {
  enabled: field.boolean({ doc: "Inverted-hull outlines on or off." }),
  targets: field.list(field.enum(outlineTargets, { doc: "Outline target group." }), {
    maxLength: outlineTargets.length,
    doc: "Which groups get outlines.",
  }),
  widthPx: field.number({ min: 0, max: 8, unit: "px", doc: "Width at 1080p reference height." }),
  opacity: ratio("Outline opacity."),
  darken: ratio("OKLab L multiplier of the base color."),
  chroma: ratio("OKLab C multiplier of the base color.", 2),
  hueDeg: field.number({ min: 0, max: 360, unit: "deg", doc: "Hue the outline is pulled toward." }),
} satisfies Fields;

const rimFields = {
  power: field.number({ min: 0, max: 10, doc: "Fresnel exponent." }),
  intensity: ratio("Rim intensity."),
  color: field.hex({ doc: "Rim color (sky-tinted white)." }),
} satisfies Fields;

const postFields = {
  ao: field.object({
    enabled: field.boolean({ doc: "Screen-space AO on or off." }),
    radius: field.number({ min: 0, max: 5, unit: "m", doc: "AO radius." }),
    intensity: ratio("AO intensity.", 2),
  }, { doc: "Ambient occlusion (GTAO)." }),
  bloom: field.object({
    enabled: field.boolean({ doc: "Bloom on or off." }),
    threshold: field.number({ min: 0, max: 10, doc: "Linear luminance threshold." }),
    strength: ratio("Bloom strength.", 2),
    radius: ratio("Bloom radius."),
  }, { doc: "Bloom on highlights and emissives." }),
  dof: field.variant("mode", {
    off: {},
    tiltShift: {
      focus: field.enum(["screen", "depth"], { doc: "Screen-space or depth-aware blur." }),
      center: ratio("Focus center, fraction of screen height."),
      band: ratio("Sharp band half-height, fraction of screen height.", 0.5),
      falloff: ratio("Band edge to max blur, fraction of screen height."),
      maxBlurPx: field.number({ min: 0, max: 32, unit: "px", doc: "Max blur radius at 1080p." }),
      highlightBoost: field.number({
        default: 1,
        min: 1,
        max: 2,
        doc: "Brightens blurred highlights.",
      }),
    },
    stage: {
      startDepth: field.number({ min: 0, max: 500, unit: "m", doc: "Background blur start." }),
      fullDepth: field.number({ min: 0, max: 500, unit: "m", doc: "Background blur maximum." }),
      maxBlurPx: field.number({ min: 0, max: 32, unit: "px", doc: "Max background blur." }),
      foregroundBlurPx: field.number({ min: 0, max: 32, unit: "px", doc: "Foreground blur." }),
    },
  }, { default: "off", doc: "Depth of field: off, Diorama tilt-shift or Storybook stage." }),
  grade: field.object({
    saturation: ratio("Saturation multiplier.", 2),
    contrast: ratio("Contrast multiplier.", 2),
    lift: field.hex({ doc: "Shadow lift color." }),
    liftAmount: ratio("Shadow lift amount."),
    gain: field.hex({ doc: "Highlight gain color." }),
    gainAmount: ratio("Highlight gain amount."),
  }, { doc: "Color grade." }),
  vignette: field.object({
    intensity: ratio("Vignette intensity."),
    smoothness: ratio("Vignette smoothness."),
    color: field.hex({ doc: "Vignette color (ink, never black)." }),
  }, { doc: "Vignette." }),
  grain: ratio("Film grain amount; 0 = off."),
} satisfies Fields;

const cameraFields = {
  projection: field.enum(["perspective", "nearOrtho"], { doc: "Projection." }),
  pitchDeg: field.number({ min: 0, max: 90, unit: "deg", doc: "Pitch down from the horizon." }),
  yawDeg: field.number({ min: -360, max: 360, unit: "deg", doc: "Yaw around +Y." }),
  rollDeg: field.number({ min: -180, max: 180, unit: "deg", doc: "Roll (0 except events)." }),
  fovDeg: field.number({ default: 22, min: 1, max: 120, unit: "deg", doc: "Vertical FOV." }),
  distance: field.number({
    default: 28,
    min: 0.1,
    max: 1_000,
    unit: "m",
    doc: "Distance to the target along the view direction.",
  }),
  lookAhead: field.number({ min: 0, max: 20, unit: "m", doc: "Look-ahead in move direction." }),
  follow: spring("Follow spring."),
  near: field.number({
    default: 1,
    min: 0.001,
    max: 1_000,
    unit: "m",
    doc: "Near plane; less than far.",
  }),
  far: field.number({ default: 120, min: 0.01, max: 100_000, unit: "m", doc: "Far plane." }),
  deadZone: field.object({
    width: field.number({ min: 0, max: 20, unit: "m", doc: "Dead zone width (X)." }),
    depth: field.number({ min: 0, max: 20, unit: "m", doc: "Dead zone depth (Z)." }),
  }, { doc: "Ground-plane dead zone around the target." }),
  targetHeight: field.number({
    min: -10,
    max: 10,
    unit: "m",
    doc: "Aim point height above the target's position.",
  }),
} satisfies Fields;

const animationFields = {
  exaggeration: ratio("Exaggeration multiplier (Diorama 0.6, Storybook 1.0).", 2),
  squashClamp: field.range({
    default: [1, 1],
    min: 0.1,
    max: 3,
    unit: "ratio",
    doc: "Squash & stretch scale clamp.",
  }),
  springs: field.object({
    bouncy: spring("Squash recovery, wobble."),
    snappy: spring("UI, quick settles."),
    soft: spring("Camera follow, floaty objects."),
  }, { doc: "Named springs." }),
  idle: field.object({
    breathScale: ratio("Breathing scale amplitude.", 0.5),
    breathPeriodS: field.range({ min: 0, max: 60, unit: "s", doc: "Breathing period range." }),
    swayDeg: field.range({ min: 0, max: 90, unit: "deg", doc: "Sway amplitude range." }),
  }, { doc: "Idle life." }),
} satisfies Fields;

const livingFields = {
  faces: field.boolean({ doc: "Living props get faces." }),
  blinkIntervalS: field.range({ min: 0, max: 60, unit: "s", doc: "Random blink interval." }),
  beatBop: field.object({
    enabled: field.boolean({ doc: "Beat bop on or off." }),
    squash: ratio("Squash amount per beat."),
    fallbackBpm: field.number({ min: 0, max: 400, doc: "Internal clock without music." }),
  }, { doc: "Props bop to the music beat." }),
  awakenTags: field.list(field.string({ maxLength: 64, doc: "Decor tag." }), {
    maxLength: 64,
    doc: "Decor with these tags gets faces and beat bop during transformation events.",
  }),
} satisfies Fields;

const vfxFields = {
  gravityScale: field.number({ min: -10, max: 10, doc: "Particle gravity multiplier." }),
  sizeScale: ratio("Particle size multiplier.", 10),
  countScale: ratio("Particle count multiplier.", 10),
  palette: field.list(field.color({ doc: "Palette slot id." }), {
    maxLength: 64,
    doc: "Palette slots particles pick colors from.",
  }),
} satisfies Fields;

const audioFields = {
  reverb: field.object({
    decayS: field.number({ min: 0, max: 20, unit: "s", doc: "Reverb decay." }),
    wet: ratio("Reverb wet mix."),
  }, { doc: "Room reverb." }),
  buses: field.object({
    music: field.number({ min: -60, max: 12, doc: "Music trim in dB." }),
    sfx: field.number({ min: -60, max: 12, doc: "SFX trim in dB." }),
    ui: field.number({ min: -60, max: 12, doc: "UI trim in dB." }),
    ambience: field.number({ min: -60, max: 12, doc: "Ambience trim in dB." }),
  }, { doc: "Bus level trims in dB." }),
  musicStyle: field.string({ maxLength: 64, doc: "Sequencer style id (audio-style.md)." }),
} satisfies Fields;

/** The `ui.colors` token keys, written as `--toy-color-<key>`. */
const uiColorKeys = [
  "panel",
  "border",
  "primary",
  "on-primary",
  "secondary",
  "on-secondary",
  "success",
  "warning",
  "danger",
  "text",
  "focus",
] as const;

const uiFields = {
  radius: field.object({
    s: field.number({ min: 0, max: 100, unit: "px", doc: "Small radius." }),
    m: field.number({ min: 0, max: 100, unit: "px", doc: "Medium radius." }),
    l: field.number({ min: 0, max: 100, unit: "px", doc: "Large radius." }),
  }, { doc: "Corner radii." }),
  borderWidth: field.number({ min: 0, max: 16, unit: "px", doc: "Border width." }),
  depth: field.number({ min: 0, max: 32, unit: "px", doc: "Toy depth (pressable shadow)." }),
  fontDisplay: field.string({ maxLength: 200, doc: "CSS font stack for headlines and buttons." }),
  fontBody: field.string({ maxLength: 200, doc: "CSS font stack for body text." }),
  colors: field.record(field.hex({ doc: "Token color." }), {
    keys: uiColorKeys,
    doc: "UI color tokens.",
  }),
} satisfies Fields;

/** Schema of a Style Preset (core field.*). */
export const stylePresetFields = {
  id: field.string({
    default: "diorama",
    maxLength: 64,
    doc: '"diorama", "storybook" or a custom id.',
  }),
  version: field.literal(1, { doc: "Shape version; bumped on breaking changes." }),
  palette: field.object(paletteFields, { doc: "Named colors." }),
  lighting: field.object(lightingFields, { doc: "Light rig and shadows." }),
  shading: field.object(shadingFields, { doc: "Diffuse model." }),
  materials: field.record(field.object(materialFamilyFields, { doc: "One material family." }), {
    keys: MATERIAL_FAMILIES,
    doc: "Per-family PBR settings (principles.md §5).",
  }),
  outline: field.object(outlineFields, { doc: "Inverted-hull outlines." }),
  rim: field.object(rimFields, { doc: "Fresnel rim light." }),
  post: field.object(postFields, { doc: "Post effects." }),
  camera: field.object(cameraFields, { doc: "Camera rig." }),
  animation: field.object(animationFields, { doc: "Motion feel." }),
  living: field.object(livingFields, { doc: "Living props." }),
  vfx: field.object(vfxFields, { doc: "Particle defaults." }),
  audio: field.object(audioFields, { doc: "Audio feel." }),
  ui: field.object(uiFields, { doc: "UI tokens." }),
} satisfies Fields;

/**
 * Recursively flattens intersections and mapped types so two structurally identical types compare
 * equal with {@link Equals}. Unions distribute; tuples stay tuples.
 */
export type Normalize<T> = T extends readonly unknown[] ? { [K in keyof T]: Normalize<T[K]> }
  : T extends object ? { [K in keyof T]: Normalize<T[K]> }
  : T;

/**
 * Exact type equality (also sensitive to optional and readonly modifiers), unlike two-way
 * assignability, which ignores a missing optional property.
 */
export type Equals<A, B> = (<T>() => T extends Normalize<A> ? 1 : 2) extends
  (<T>() => T extends Normalize<B> ? 1 : 2) ? true : false;

/** Compiles only when given `true`. */
export type Assert<T extends true> = T;

/**
 * Compile-time proof that the schema describes exactly `StylePreset`. If this line fails to
 * compile, the schema and `style_preset.ts` disagree; fix whichever is wrong.
 */
export type StylePresetSchemaMatchesType = Assert<
  Equals<FieldsData<typeof stylePresetFields>, StylePreset>
>;
