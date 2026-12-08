/**
 * @toyart/style: the one shared toy art style system and its presets, "diorama" (top-down toy
 * world) and "storybook" (side-scrolling platformer).
 *
 * - Plain-data Style Presets shipped as JSON assets (`presets/*.style.json`, generated JSON Schema):
 *   palette, lighting, shading, materials, outline and rim, post effects, camera, animation feel,
 *   living props, VFX, audio feel, UI tokens, sky, fog and Parallax Layers.
 * - Style Colors that follow palette swaps, named palettes, the Shared Palette Slots.
 * - The Style Vector: blends, overrides, Style Layers, Style Zones and transitions as weighted lerps
 *   of one flat vector, evaluated in a Tick phase (`style.evaluate`).
 * - Art-style checks as data, the `style` Resource (`StyleState`) every package reads.
 *
 * The binding API contracts are docs/architecture/m03-runtime-api.md §3–§4 and
 * docs/architecture/m01-runtime-api.md §4.
 *
 * @module
 */

export type {
  AnimationFeel,
  AudioFeel,
  BlobShadowStyle,
  CameraStyle,
  CutoutFeel,
  EnvironmentLightStyle,
  FeelSpringName,
  FogStyle,
  Hex,
  LightingMood,
  LightingStyle,
  LivingStyle,
  MaterialBakeStyle,
  MaterialFamilyStyle,
  OutlineStyle,
  OutlineTarget,
  ParallaxLayerStyle,
  ParallaxStyle,
  PostStyle,
  RimStyle,
  ShadingStyle,
  ShaftStyle,
  SideScrollerCameraStyle,
  SkyStyle,
  SpringParams,
  SquashFeel,
  StyleBakeRecipe,
  StyleOverride,
  StylePalette,
  StylePreset,
  StylePresetId,
  UiTokens,
  VfxStyle,
} from "./src/style_preset.ts";
export type { SfxRole } from "./src/sfx_roles.ts";
export { SFX_ROLE_SOUND, SFX_ROLES } from "./src/sfx_roles.ts";
export type { DetailRecipeId, MaterialFamilyId } from "./src/families.ts";
export { DETAIL_RECIPES, FAMILY_DETAIL_RECIPE, MATERIAL_FAMILIES } from "./src/families.ts";
export type { PaletteKey, StyleColor } from "./src/style_color.ts";
export { PALETTE_KEYS, resolveStyleColor } from "./src/style_color.ts";
export { dioramaPreset } from "./src/presets/diorama.ts";
export { storybookPreset } from "./src/presets/storybook.ts";
export type { ShippedPaletteId } from "./src/presets/palettes.ts";
export { SHIPPED_PALETTES } from "./src/presets/palettes.ts";
export { SHARED_PALETTE_SLOTS, WHITE_SLOTS } from "./src/presets/shared_slots.ts";
export { getStylePreset, resolveStyle } from "./src/resolve_style.ts";
export { stylePresetFields } from "./src/style_preset_schema.ts";
export { REQUIRED_PALETTE_SLOTS, validateStylePreset } from "./src/validate_style_preset.ts";
export type {
  StylePresetDocument,
  StylePresetDocumentFormat,
} from "./src/style_preset_document.ts";
export {
  STYLE_PRESET_DOCUMENT_PREFIX,
  stylePresetDocumentFormat,
} from "./src/style_preset_document.ts";
export { resolveColor } from "./src/resolve_color.ts";
export type { StyleCheckIssue } from "./src/checks/check_style_preset.ts";
export { checkStylePreset, oklchLightness } from "./src/checks/check_style_preset.ts";
export {
  READABILITY_BACKGROUNDS,
  READABILITY_EXCEPTIONS,
} from "./src/checks/readability_backgrounds.ts";
export { simulateColorVision } from "./src/checks/color_vision.ts";
export type { StyleChannel, StyleChannelKind, StyleLayout } from "./src/vector/style_layout.ts";
export { STYLE_LAYOUT, styleChannel } from "./src/vector/style_layout.ts";
export type { FloatTarget } from "./src/vector/oklab.ts";
export {
  hexToOklab,
  linearSrgbToOklab,
  linearToSrgb,
  oklabToHex,
  oklabToLinearSrgb,
  srgb8ToOklab,
  srgbToLinear,
} from "./src/vector/oklab.ts";
export type { PaletteVectorView } from "./src/vector/palette_vector.ts";
export { MISSING_COLOR } from "./src/vector/palette_vector.ts";
export type { StyleBlendSpec, StyleSpec } from "./src/style_spec.ts";
export { completeStylePreset, resolveStyleSpec } from "./src/style_spec.ts";
// M21 §4 (STY-14): Lighting Moods and the Style v3 bake recipe list.
export { MOOD_SECTIONS } from "./src/moods/lighting_mood.ts";
export { expandMood } from "./src/moods/expand_mood.ts";
export { STYLE_BAKE_RECIPES } from "./src/style_preset_sections/materials.ts";
export type { StyleRegistry } from "./src/style_registry.ts";
export { createStyleRegistry } from "./src/style_registry.ts";
export type {
  StyleLayer,
  StyleLayerInfo,
  StyleLayerOptions,
  StyleState,
  StyleTransition,
  StyleTransitionOptions,
} from "./src/style_state.ts";
export { StyleAnchor, StyleZone } from "./src/zones/style_zone.ts";
export { StyleOverrideComponent } from "./src/style_override_component.ts";
export { StyleTransitionFinished } from "./src/style_events.ts";
export type { StylePluginOptions } from "./src/style_plugin.ts";
export { createStylePlugin } from "./src/style_plugin.ts";
/** The style error catalog (TAE4xxx), for sibling engine packages and tools. */
export { styleErrors } from "./src/style_errors.ts";
export { styleInfo } from "./src/package_info.ts";
export type { ColorVisionMode } from "./src/accessibility/color_vision_mode.ts";
export { COLOR_VISION_MODES } from "./src/accessibility/color_vision_mode.ts";
// M18 §13.2 (A11Y-02): Signal Slots, the Colour Vision Layers and their check (TAE4014).
export type {
  SignalPaletteSlot,
  SignalPlayerColor,
  SignalSlot,
  SignalUiColor,
} from "./src/accessibility/signal_slots.ts";
export {
  GROUND_SLOTS,
  SIGNAL_PALETTE_SLOTS,
  SIGNAL_PLAYER_COLORS,
  SIGNAL_SLOTS,
  SIGNAL_UI_COLORS,
} from "./src/accessibility/signal_slots.ts";
export type {
  ActiveColorVisionMode,
  ColorVisionLayerId,
} from "./src/accessibility/color_vision_layers.ts";
export {
  COLOR_VISION_LAYER_PRIORITY,
  COLOR_VISION_LAYERS,
  colorVisionLayerId,
  registerColorVisionLayers,
} from "./src/accessibility/color_vision_layers.ts";
export type { ColorVisionProblem } from "./src/checks/color_vision_check.ts";
export {
  assertColorVisionSafe,
  colorVisionError,
  colorVisionProblems,
} from "./src/checks/color_vision_check.ts";
export type { SimulatedColorVision } from "./src/checks/color_vision.ts";
