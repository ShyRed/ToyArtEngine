/**
 * The Style Preset data model (STY-01): the docs/art-style/style-system.md sketch, the M01
 * CameraStyle refinements (§4 of the M01 contract) and the M03 additions (M03 contract §3.1).
 * Each section's interfaces live in `style_preset_sections/*.ts` and are re-exported here.
 *
 * @module
 */

import type { DeepPartial, Hex } from "@toyart/core";
import type { MaterialFamilyId } from "./families.ts";
import type { AnimationFeel } from "./style_preset_sections/animation.ts";
import type { CameraStyle } from "./style_preset_sections/camera.ts";
import type { LightingStyle } from "./style_preset_sections/lighting.ts";
import type {
  AudioFeel,
  LivingStyle,
  UiTokens,
  VfxStyle,
} from "./style_preset_sections/living_vfx_audio_ui.ts";
import type { MaterialFamilyStyle } from "./style_preset_sections/materials.ts";
import type { OutlineStyle, RimStyle } from "./style_preset_sections/outline_rim.ts";
import type { PostStyle } from "./style_preset_sections/post.ts";
import type { ShadingStyle } from "./style_preset_sections/shading.ts";
import type { ShaftStyle } from "./style_preset_sections/shafts.ts";
import type { LightingMood } from "./moods/lighting_mood.ts";
import type {
  FogStyle,
  ParallaxStyle,
  SkyStyle,
} from "./style_preset_sections/sky_fog_parallax.ts";

export type { Hex, SpringParams } from "@toyart/core";
export type { MaterialFamilyId } from "./families.ts";
export { MATERIAL_FAMILIES } from "./families.ts";
export type { SfxRole } from "./sfx_roles.ts";
export type {
  AnimationFeel,
  CutoutFeel,
  FeelSpringName,
  SquashFeel,
} from "./style_preset_sections/animation.ts";
export type { CameraStyle, SideScrollerCameraStyle } from "./style_preset_sections/camera.ts";
export type {
  BlobShadowStyle,
  EnvironmentLightStyle,
  LightingStyle,
} from "./style_preset_sections/lighting.ts";
export type {
  AudioFeel,
  LivingStyle,
  UiTokens,
  VfxStyle,
} from "./style_preset_sections/living_vfx_audio_ui.ts";
export type {
  MaterialBakeStyle,
  MaterialFamilyStyle,
  StyleBakeRecipe,
} from "./style_preset_sections/materials.ts";
export type { OutlineStyle, OutlineTarget, RimStyle } from "./style_preset_sections/outline_rim.ts";
export type { PostStyle } from "./style_preset_sections/post.ts";
export type { ShadingStyle } from "./style_preset_sections/shading.ts";
export type { ShaftStyle } from "./style_preset_sections/shafts.ts";
export type { LightingMood } from "./moods/lighting_mood.ts";
export type {
  FogStyle,
  ParallaxLayerStyle,
  ParallaxStyle,
  SkyStyle,
} from "./style_preset_sections/sky_fog_parallax.ts";

/** A complete, serializable look. Every field is required (custom presets: completeStylePreset). */
export interface StylePreset {
  /** "diorama", "storybook" or a custom id. */
  id: string;
  /**
   * Bump on breaking changes to the shape (M03's required additions kept 1, ADR 0039; M14's Audio
   * Feel fields made it 2, with a `stylePreset` document migration; M21's Lighting Moods, shafts,
   * environment light, sky haze and Material Family bakes made it 3; M22's UI sound roles
   * `uiMove`, `uiBack`, `uiOpen` and `uiClose` made it 4).
   */
  version: 4;
  /** Active Lighting Mood id (kebab-case); must be a key of `moods` (TAE4015). */
  mood: string;
  /** Named Lighting Moods; the active one is applied over the preset's own values. At least one. */
  moods: Record<string, LightingMood>;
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
  /** Sky gradient, sun disc and procedural clouds (REN-21). */
  sky: SkyStyle;
  /** Distance and height fog (REN-22). */
  fog: FogStyle;
  /** Atmospheric look of the side-scroller Parallax Layers L0..L5 (REN-21, storybook.md). */
  parallax: ParallaxStyle;
  /** Light shafts: god rays and Shaft Cards (REN-34). */
  shafts: ShaftStyle;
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

/**
 * Any subset of a preset; used for game tweaks, biomes, Style Layers and transformation events.
 * `palette` may also be a registered palette id ("storybook/twilight"), which expands to that full
 * palette (STY-09; TAE4006 for an unknown id).
 */
export type StyleOverride = DeepPartial<Omit<StylePreset, "palette">> & {
  palette?: string | DeepPartial<StylePalette>;
};

/** Shipped Style Preset ids. */
export type StylePresetId = "diorama" | "storybook";
