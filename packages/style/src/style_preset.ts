/**
 * The Style Preset data model (STY-01): the docs/art-style/style-system.md sketch, plus the M01
 * CameraStyle refinements (§4 of the M01 contract).
 *
 * @module
 */

import type { DeepPartial, Hex, SpringParams } from "@toyart/core";

export type { Hex, SpringParams } from "@toyart/core";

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

/** All family ids in documentation order (render uses it for the `mesh.family` enum). */
export const MATERIAL_FAMILIES: readonly [MaterialFamilyId, ...MaterialFamilyId[]] = [
  "vinyl",
  "glossyPlastic",
  "clay",
  "felt",
  "wood",
  "ceramic",
  "fabric",
  "paper",
  "gelWater",
  "collectible",
  "emissive",
];

/** A complete, serializable look. Every field has a default in the shipped presets. */
export interface StylePreset {
  /** "diorama", "storybook" or a custom id. */
  id: string;
  /** Bump on breaking changes to the shape. */
  version: 1;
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
  /** e.g. { "felt-grass": "#76C255", "coral": "#FF7B6B", ... } */
  slots: Record<string, Hex>;
  ink: Hex;
  shadowTint: Hex;
  aoTint: Hex;
  sky: Hex;
  horizon: Hex;
  bounce: Hex;
}

/** Key, hemisphere, ambient and optional back light, plus shadow settings. */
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
    /** Shadow maps on or off. */
    enabled: boolean;
    /** shadowStrength, 0.30–0.65 (tint hue comes from palette.shadowTint). */
    strength: number;
    /** 0.45–0.70. */
    minBrightness: number;
    /** PCF light.shadow.radius. */
    softnessTexels: number;
    /** 0.30–0.80 (tint hue comes from palette.aoTint). */
    aoStrength: number;
  };
}

/** Diffuse model: soft wrap or toon bands. */
export interface ShadingStyle {
  /** The renderer turns this into the uniform toonMix (soft = 0, toon = 1). */
  mode: "soft" | "toon";
  /** Half-Lambert wrap, 0–0.5. */
  wrap: number;
  /** Toon only. */
  bands?: { thresholds: number[]; values: number[]; softness: number };
  specular?: { threshold: number; softness: number; intensity: number };
  /** OKLab L offsets. */
  gradient: { top: number; bottom: number; hueShiftDeg: number };
}

/** One material family's PBR ranges and options. */
export interface MaterialFamilyStyle {
  roughness: number;
  metalness: number;
  sheen?: { amount: number; roughness: number; lighten: number };
  clearcoat?: { amount: number; roughness: number };
  transmission?: number;
  /** Overrides shading.wrap for this family. */
  wrap?: number;
  microDetail?: { recipe: string; scale: number; strength: number };
}

/** Inverted-hull outline settings. */
export interface OutlineStyle {
  enabled: boolean;
  targets: Array<"characters" | "interactive" | "collectibles" | "hazards" | "environment">;
  /** At 1080p reference height. */
  widthPx: number;
  opacity: number;
  /** L multiplier, e.g. 0.45. */
  darken: number;
  /** C multiplier, e.g. 1.1. */
  chroma: number;
  /** Hue the outline is pulled toward, e.g. 280. */
  hueDeg: number;
}

/** Fresnel rim light. */
export interface RimStyle {
  power: number;
  intensity: number;
  color: Hex;
}

/** Post effects. */
export interface PostStyle {
  ao: { enabled: boolean; radius: number; intensity: number };
  bloom: { enabled: boolean; threshold: number; strength: number; radius: number };
  dof:
    | { mode: "off" }
    | {
      /** Diorama, see diorama.md "Tilt-shift and post FX". */
      mode: "tiltShift";
      focus: "screen" | "depth";
      /** Focus center, fraction of screen height. */
      center: number;
      /** Sharp band half-height, fraction of screen height. */
      band: number;
      /** Fraction of screen height. */
      falloff: number;
      /** At 1080p. */
      maxBlurPx: number;
      highlightBoost: number;
    }
    | {
      /** Storybook: sharp gameplay plane, blurred foreground and background. */
      mode: "stage";
      /** Meters behind z = 0 where background blur starts. */
      startDepth: number;
      /** Meters behind z = 0 where it reaches maxBlurPx. */
      fullDepth: number;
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
  /** color = ink, never black. */
  vignette: { intensity: number; smoothness: number; color: Hex };
  /** 0 = off. */
  grain: number;
}

/** M01 refinement of CameraStyle: near/far planes, follow dead zone and target height from diorama.md. */
export interface CameraStyle {
  projection: "perspective" | "nearOrtho";
  pitchDeg: number;
  yawDeg: number;
  /** 0 except during transformation events. */
  rollDeg: number;
  fovDeg: number;
  distance: number;
  lookAhead: number;
  follow: SpringParams;
  /** Added in M01. Diorama: 1 / 120. */
  near: number;
  far: number;
  /** Added in M01: ground-plane dead zone around the target, meters. Diorama: { width: 1.0, depth: 0.6 }. */
  deadZone: { width: number; depth: number };
  /** Added in M01: aim point height above the target's position. Diorama: 0.5. */
  targetHeight: number;
}

/** Motion feel. */
export interface AnimationFeel {
  /** Diorama 0.6, Storybook 1.0. */
  exaggeration: number;
  /** e.g. [0.6, 1.4]. */
  squashClamp: [number, number];
  springs: { bouncy: SpringParams; snappy: SpringParams; soft: SpringParams };
  idle: { breathScale: number; breathPeriodS: [number, number]; swayDeg: [number, number] };
}

/** Living props: faces, blinking, beat bop. */
export interface LivingStyle {
  faces: boolean;
  blinkIntervalS: [number, number];
  beatBop: { enabled: boolean; squash: number; fallbackBpm: number };
  /** Decor with these tags gets faces + beatBop (transformation events). */
  awakenTags: string[];
}

/** Particle defaults. */
export interface VfxStyle {
  gravityScale: number;
  sizeScale: number;
  countScale: number;
  palette: string[];
}

/** Audio feel. */
export interface AudioFeel {
  reverb: { decayS: number; wet: number };
  /** dB trims. */
  buses: { music: number; sfx: number; ui: number; ambience: number };
  /** Sequencer style id from audio-style.md, e.g. "cozy-village". */
  musicStyle: string;
}

/** UI tokens written as `--toy-*` CSS custom properties on the Overlay root. */
export interface UiTokens {
  radius: { s: number; m: number; l: number };
  borderWidth: number;
  depth: number;
  fontDisplay: string;
  fontBody: string;
  /** Written as --toy-color-<key>; contrast rules in principles.md §11.1. */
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
  >;
}

/**
 * Any subset of a preset; used for game tweaks, biomes and transformation events.
 * `palette` may also be a registered palette id ("storybook/twilight"), which expands to that full
 * palette (supported from STY-04; M01 throws TAE4004).
 */
export type StyleOverride = DeepPartial<Omit<StylePreset, "palette">> & {
  palette?: string | DeepPartial<StylePalette>;
};

/** Shipped Style Preset ids in M01 ("storybook" arrives with STY-03 in M03). */
export type StylePresetId = "diorama";
