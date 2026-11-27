/**
 * @toyart/style: the one shared toy art style system and its presets. M01 ships "diorama"
 * (top-down toy world); "storybook" (side-scrolling platformer) arrives in M03.
 *
 * - Plain-data Style Presets: palette, lighting, shading, materials, outline and rim, post effects,
 *   camera, animation feel, living props, VFX, audio feel and UI tokens.
 * - Validation against a core schema, overrides, palette lookups.
 * - The `style` Resource (`StyleState`) every package reads.
 *
 * The binding API contract is docs/architecture/m01-runtime-api.md §4.
 *
 * @module
 */

export type {
  AnimationFeel,
  AudioFeel,
  CameraStyle,
  Hex,
  LightingStyle,
  LivingStyle,
  MaterialFamilyId,
  MaterialFamilyStyle,
  OutlineStyle,
  PostStyle,
  RimStyle,
  ShadingStyle,
  SpringParams,
  StyleOverride,
  StylePalette,
  StylePreset,
  StylePresetId,
  UiTokens,
  VfxStyle,
} from "./src/style_preset.ts";
export { MATERIAL_FAMILIES } from "./src/style_preset.ts";
export { dioramaPreset } from "./src/presets/diorama.ts";
export { getStylePreset, resolveStyle } from "./src/resolve_style.ts";
export { stylePresetFields } from "./src/style_preset_schema.ts";
export { validateStylePreset } from "./src/validate_style_preset.ts";
export { resolveColor } from "./src/resolve_color.ts";
export type { StyleState } from "./src/style_state.ts";
export { createStylePlugin } from "./src/style_plugin.ts";
/** The style error catalog (TAE4xxx), for sibling engine packages and tools. */
export { styleErrors } from "./src/style_errors.ts";
export { styleInfo } from "./src/package_info.ts";
