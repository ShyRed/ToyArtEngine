/**
 * @toyart/ui: the HTML/CSS game UI layer over the canvas (UI-01..UI-16, M05).
 *
 * - The Overlay with its eleven Overlay Slots and fixed layers (`ui.mount`).
 * - Bound Values: selectors over the World pulled once per Frame by `ui.flush` (`ui.bind`), UI
 *   cells, DOM writers and localized text that write only on change.
 * - The UI Theme (`--toy-*` custom properties from the Style Vector), world-anchored elements and
 *   speech bubbles, Screens with focus groups and menu navigation, dialogs, toasts, HUD widgets,
 *   the Choice Stepper and the loading screen.
 * - String Tables with an ICU message subset, Glyph Sets and the `<toy-glyph>` element.
 * - The optional Preact binding as the subpath `@toyart/ui/preact` (Games use
 *   `@toyart/engine/preact`).
 *
 * - M22: Design Tokens in three tiers, the Studio Theme of the engine tools, the bundled fonts
 *   (`ui.fonts`) and the icon sprite with `<toy-icon>` (docs/architecture/m22-runtime-api.md
 *   §3–§6).
 *
 * The binding API contract is docs/architecture/m05-runtime-api.md §3–§12 and §14.
 *
 * @module
 */

import type { PackageInfo } from "@toyart/core";

export type {
  BindOptions,
  Bound,
  Equality,
  QuerySelector,
  Selector,
} from "./src/bindings/bound.ts";
export { shallowEqual } from "./src/bindings/bound.ts";
export type { UiCell } from "./src/bindings/cell.ts";
export type { UiSchedule } from "./src/bindings/schedule.ts";
export type {
  UiBaseElement,
  UiDocument,
  UiElement,
  UiNode,
  UiRect,
  UiText,
} from "./src/dom/ui_dom.ts";
export type { TextTarget } from "./src/dom/writers.ts";
export type { OverlayLayerName, OverlaySlotName } from "./src/overlay/slot_names.ts";
export { OVERLAY_SLOTS } from "./src/overlay/slot_names.ts";
export type { UiTheme } from "./src/theme/theme_writer.ts";
export { themeVariables, UI_THEME_VARIABLES } from "./src/theme/theme_variables.ts";
// M18 §13.3 (A11Y-03): Text Scale limits. The High Contrast variant and the per-mode Player
// Colours load lazily inside the UI Theme and are not exported (§2.3).
export { UI_TEXT_SCALE_MAX, UI_TEXT_SCALE_MIN } from "./src/theme/theme_accessibility.ts";
// M22 §3 (UI-19): the Design Token tiers, the contrast rules and the semantic/component CSS.
export type { AnimatedToken, TokenTier } from "./src/theme/tokens.ts";
export {
  ANIMATED_TOKENS,
  COMPONENT_TOKENS,
  SEMANTIC_TOKENS,
  TOKEN_TIERS,
} from "./src/theme/tokens.ts";
export { tokensCss } from "./src/theme/tokens_css.ts";
export type { TokenContrastPair } from "./src/theme/token_contrast.ts";
export { contrastRatio, TOKEN_CONTRAST_PAIRS } from "./src/theme/token_contrast.ts";
// M22 §6 (EDT-27): the Studio Theme of the engine tools (load it only with the editor or dev tools).
export type { StudioPalette, StudioVariant } from "./src/theme/studio_theme.ts";
export { STUDIO_THEME, studioThemeCss } from "./src/theme/studio_theme.ts";
export { STUDIO_SCOPE } from "./src/theme/studio_components_css.ts";
// M22 §4 (UI-20): bundled fonts (`ui.fonts`).
export type { FontFaceFile, FontRole } from "./src/fonts/font_types.ts";
export type { UiFonts } from "./src/fonts/ui_fonts.ts";
export { FONT_LOAD_WAIT_S } from "./src/fonts/ui_fonts.ts";
export { FONT_FAMILIES, fontStack } from "./src/fonts/font_families.ts";
// M22 §5 (UI-21): the icon sprite and <toy-icon>.
export type { IconName } from "./src/icons/icon_names.g.ts";
export { ICON_NAMES } from "./src/icons/icon_names.g.ts";
export { ICON_SPRITE_URL, iconHref } from "./src/icons/icon_sprite.ts";
export { defineToyIcon, toyIcon } from "./src/icons/toy_icon_element.ts";
// M18 §12.5 (INP-10): the Touch Controls style sheet (its rules load on demand), mounted by the
// engine's touch glue.
export { mountTouchCss } from "./src/overlay/mount_touch_css.ts";
export type { Anchor, AnchorOptions, OverlayPoint, UiProjector } from "./src/anchors/anchors.ts";
export type { ScreenDefinition, ScreenHost, ScreenView } from "./src/screens/define_screen.ts";
export { defineScreen } from "./src/screens/define_screen.ts";
export type {
  OpenOnOptions,
  ScreenHandle,
  ScreenPushOptions,
  ScreenStack,
} from "./src/screens/screen_stack.ts";
export {
  LOCAL_PLAYER_COLORS,
  localPlayerColor,
  localPlayerColorVariable,
} from "./src/local/local_player_colors.ts";
export type { FocusGroup, FocusGroupOptions } from "./src/screens/focus_group.ts";
export type { DialogAction, DialogOptions } from "./src/widgets/dialog.ts";
export type { SpeechHandle, SpeechOptions } from "./src/widgets/speech.ts";
export type { ToastHandle, ToastOptions, UiToasts } from "./src/widgets/toast_types.ts";
export { TOAST_ICONS } from "./src/widgets/toast_types.ts";
export type { DialogBox, DialogBoxChoice, DialogBoxOptions } from "./src/widgets/dialog_box.ts";
export { dialogBox } from "./src/widgets/dialog_box.ts";
export type { TypewriterOptions, TypewriterWidget } from "./src/widgets/typewriter.ts";
export { typewriter, TYPEWRITER_CPS } from "./src/widgets/typewriter.ts";
export type {
  SoundCue,
  SoundCuesWidget,
  SubtitleLine,
  SubtitleOptions,
  SubtitlesWidget,
} from "./src/widgets/caption_widget_types.ts";
export { DEFAULT_SUBTITLE_OPTIONS } from "./src/widgets/lazy_caption_widgets.ts";
export type {
  LoadingProgress,
  LoadingScreenFactory,
  LoadingView,
} from "./src/widgets/loading_screen.ts";
export type { HudWidget, HudWidgetOptions } from "./src/widgets/hud/hud_widget.ts";
export { hudCounter } from "./src/widgets/hud/hud_counter.ts";
export { hudHearts } from "./src/widgets/hud/hud_hearts.ts";
export { hudBar } from "./src/widgets/hud/hud_bar.ts";
export { hudTimer } from "./src/widgets/hud/hud_timer.ts";
export { hudObjective } from "./src/widgets/hud/hud_objective.ts";
export { hudMinimap } from "./src/widgets/hud/hud_minimap.ts";
export type { ChoiceStepperOptions } from "./src/widgets/choice_stepper.ts";
export { choiceStepper } from "./src/widgets/choice_stepper.ts";
// M16 §17.2 (UI-15): control widgets for settings and menus (tree-shaken unless imported).
export type { SliderControlOptions } from "./src/widgets/slider_control.ts";
export { sliderControl } from "./src/widgets/slider_control.ts";
export type { ToggleControlOptions } from "./src/widgets/toggle_control.ts";
export { toggleControl } from "./src/widgets/toggle_control.ts";
export type { TabStripOptions, TabStripTab } from "./src/widgets/tab_strip.ts";
export { tabStrip } from "./src/widgets/tab_strip.ts";
export type { MenuListItem, MenuListOptions } from "./src/widgets/menu_list.ts";
export { menuList } from "./src/widgets/menu_list.ts";
// M22 §13 (UI-22): the default Screens v2 rules, added by the engine's default Screens.
export { ensureScreensCss, PAUSE_BLUR_PX, SCREENS_CSS } from "./src/widgets/screens_css.ts";
export type { CompiledMessage, MessageArgs } from "./src/localization/message_format.ts";
export { compileMessage } from "./src/localization/message_format.ts";
export type { StringTableDocument } from "./src/localization/string_table_format.ts";
export { stringTableFormat } from "./src/localization/string_table_format.ts";
export type { Localization, MessageArgSelectors } from "./src/localization/localization.ts";
export { resolveLocale } from "./src/localization/resolve_locale.ts";
// M22 §2.3: the engine `en` texts, so engine code reads them instead of a second copy.
export { ENGINE_ENGLISH_STRINGS } from "./src/localization/engine_strings.ts";
// M22 §19.2 (QA-23): the Pseudo-locale, listed in dev and automation builds only.
export { PSEUDO_LOCALE, pseudoLocalize } from "./src/localization/pseudo_locale.ts";
// M22 §13.4 (UI-22): the device `data-toy-input` on the Overlay root names.
export type { InputDevice } from "./src/input_device_attribute.ts";
export type { StringTableReport } from "./src/localization/compare_tables.ts";
export { compareStringTables } from "./src/localization/compare_tables.ts";
export type { GlyphDescription, GlyphSetDocument } from "./src/glyphs/glyph_set_format.ts";
export { glyphSetFormat } from "./src/glyphs/glyph_set_format.ts";
export type { GamepadGlyphStyle, UiGlyphs } from "./src/glyphs/ui_glyphs.ts";
export { defaultGlyph } from "./src/glyphs/default_glyphs.ts";
export { defineToyGlyphElement } from "./src/glyphs/toy_glyph_element.ts";
export type { UiRuntime, UiRuntimeInternal } from "./src/ui_runtime.ts";
// M22 §15.3 (UI-24): UI sound events; the engine plays the Audio Feel `ui*` roles for them.
export type { UiSoundEvent, UiSounds } from "./src/ui_sounds.ts";
export { UI_SOUND_EVENTS } from "./src/ui_sounds.ts";
export { uiRuntimeInternal } from "./src/ui_runtime.ts";
export type { UiOptions, UiPluginOptions } from "./src/ui_plugin.ts";
export { createUiPlugin, getUi } from "./src/ui_plugin.ts";
/** The ui error catalog (TAE94xx, TAE95xx), for sibling engine packages and tools. */
export { uiErrors } from "./src/ui_errors.ts";

/** Describes `@toyart/ui`. */
export const uiInfo: PackageInfo = {
  name: "@toyart/ui",
  version: "0.0.0",
  dependsOn: ["@toyart/core", "@toyart/input", "@toyart/style", "@toyart/assets"],
};
