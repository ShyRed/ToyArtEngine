/**
 * The Accessibility tab of the settings Screen (M16 contract §17.1): reduce motion (follow the
 * system, on, off), readable font, camera shake (0–100 %), subtitles, captions, subtitle size,
 * subtitle background (0–100 %), Sound Cue Indicators and the UI Theme ("style" or a registered
 * Style Preset). Each control writes its `accessibility.*` field (the UI Theme writes `theme`).
 * Since M18 (§14) the M18 rows follow: Text size, Colour vision, High contrast, Reduce flashing,
 * Hold to toggle (only when the Game names `input.toggleActions`), Game speed (disabled in a
 * Room), Jump assist and Aim assist. Since M22 (§13.6) two sliders set the menu repeat delay
 * (250–1000 ms) and interval (60–300 ms) of settings v5.
 *
 * @module
 */

import type { Input } from "@toyart/input";
import { COLOR_VISION_MODES, type ColorVisionMode } from "@toyart/style";
import {
  choiceStepper,
  type HudWidget,
  sliderControl,
  toggleControl,
  type UiRuntime,
} from "@toyart/ui";
import { isRoomStatusOnline } from "../../settings/apply_accessibility_settings.ts";
import {
  SETTINGS_MENU_REPEAT_DELAY_MAX_S,
  SETTINGS_MENU_REPEAT_DELAY_MIN_S,
  SETTINGS_MENU_REPEAT_INTERVAL_MAX_S,
  SETTINGS_MENU_REPEAT_INTERVAL_MIN_S,
  SUBTITLE_SIZES,
} from "../../settings/settings_format.ts";
import {
  percentSlider,
  type SettingsTabBuilder,
  type SettingsTabHost,
  widgetContent,
} from "./settings_tab.ts";

/** The UI Theme choices the tab offers (those the Game's style registry knows). */
export const THEME_CHOICES: readonly { readonly value: string; readonly key: string }[] = [
  { value: "style", key: "engine.settings.theme.style" },
  { value: "diorama", key: "engine.settings.theme.diorama" },
  { value: "storybook", key: "engine.settings.theme.storybook" },
];

/** The String Table key of each subtitle size. */
const SIZE_KEYS: Readonly<Record<typeof SUBTITLE_SIZES[number], string>> = {
  small: "engine.settings.size.small",
  medium: "engine.settings.size.medium",
  large: "engine.settings.size.large",
};

/** Builds the Accessibility tab. */
export const accessibilityTab: SettingsTabBuilder = (host) => {
  const { ui, settings } = host;
  const a11y = () => settings.value.accessibility;
  const toggle = (labelKey: string, read: () => boolean, write: (on: boolean) => void) =>
    toggleControl(ui, { labelKey, value: read, onChange: write });
  const themes = THEME_CHOICES.filter((choice) => ui.theme.isKnownSource(choice.value));
  const widgets = [
    choiceStepper(ui, {
      labelKey: "engine.settings.reduceMotion",
      choices: [
        { value: "system", key: "engine.settings.followSystem" },
        { value: "on", key: "engine.settings.on" },
        { value: "off", key: "engine.settings.off" },
      ],
      value: () => a11y().reduceMotion,
      onChange: (reduceMotion) => settings.update({ accessibility: { reduceMotion } }),
    }),
    toggle(
      "engine.settings.readableFont",
      () => a11y().readableFont,
      (readableFont) => settings.update({ accessibility: { readableFont } }),
    ),
    percentSlider(ui, {
      labelKey: "engine.settings.cameraShake",
      value: () => a11y().cameraShake,
      onChange: (cameraShake) => settings.update({ accessibility: { cameraShake } }),
    }),
    toggle(
      "engine.settings.subtitles",
      () => a11y().subtitles,
      (subtitles) => settings.update({ accessibility: { subtitles } }),
    ),
    toggle(
      "engine.settings.captions",
      () => a11y().captions,
      (captions) => settings.update({ accessibility: { captions } }),
    ),
    choiceStepper(ui, {
      labelKey: "engine.settings.subtitleSize",
      choices: SUBTITLE_SIZES.map((value) => ({ value, key: SIZE_KEYS[value] })),
      value: () => a11y().subtitleSize,
      onChange: (subtitleSize) => settings.update({ accessibility: { subtitleSize } }),
      wrap: false,
    }),
    percentSlider(ui, {
      labelKey: "engine.settings.subtitleBackground",
      value: () => a11y().subtitleBackground,
      onChange: (subtitleBackground) => settings.update({ accessibility: { subtitleBackground } }),
    }),
    toggle(
      "engine.settings.soundCues",
      () => a11y().soundCues,
      (soundCues) => settings.update({ accessibility: { soundCues } }),
    ),
  ];
  if (themes.length >= 2) {
    widgets.push(choiceStepper(ui, {
      labelKey: "engine.settings.theme",
      choices: themes,
      value: () => settings.value.theme,
      onChange: (theme) => settings.update({ theme }),
    }));
  }
  widgets.push(...m18Rows(host), ...menuRepeatRows(host));
  return widgetContent(widgets);
};

/** The String Table key of each colour vision mode. */
const COLOR_VISION_KEYS: Readonly<Record<ColorVisionMode, string>> = {
  off: "engine.settings.colorVision.off",
  protanopia: "engine.settings.colorVision.protanopia",
  deuteranopia: "engine.settings.colorVision.deuteranopia",
  tritanopia: "engine.settings.colorVision.tritanopia",
};

/** The Game's `input.toggleActions` (the input runtime's resolved options), empty when none. */
export function toggleActionNames(input: Input): readonly string[] {
  const options = (input as { readonly options?: { readonly toggleActions?: readonly string[] } })
    .options;
  return options?.toggleActions ?? [];
}

/**
 * The M18 rows (§14): Text size (100–200 %, step 25), Colour vision, High contrast, Reduce
 * flashing, Hold to toggle (only when the Game names `toggleActions`), Game speed (50–100 %, step
 * 10; disabled in a Room with a hint), Jump assist and Aim assist.
 */
function m18Rows(host: SettingsTabHost): HudWidget[] {
  const { ui, settings, input, room } = host;
  const a11y = () => settings.value.accessibility;
  const toggle = (labelKey: string, read: () => boolean, write: (on: boolean) => void) =>
    toggleControl(ui, { labelKey, value: read, onChange: write });
  const rows: HudWidget[] = [
    percentSlider(ui, {
      labelKey: "engine.settings.textScale",
      min: 100,
      max: 200,
      step: 25,
      value: () => a11y().textScale,
      onChange: (textScale) => settings.update({ accessibility: { textScale } }),
    }),
    choiceStepper<ColorVisionMode>(ui, {
      labelKey: "engine.settings.colorVision",
      choices: COLOR_VISION_MODES.map((value) => ({ value, key: COLOR_VISION_KEYS[value] })),
      value: () => a11y().colorVision,
      onChange: (colorVision) => settings.update({ accessibility: { colorVision } }),
    }),
    toggle(
      "engine.settings.highContrast",
      () => a11y().highContrast,
      (highContrast) => settings.update({ accessibility: { highContrast } }),
    ),
    toggle(
      "engine.settings.reduceFlashing",
      () => a11y().reduceFlashing,
      (reduceFlashing) => settings.update({ accessibility: { reduceFlashing } }),
    ),
  ];
  if (toggleActionNames(input).length > 0) {
    rows.push(toggle(
      "engine.settings.holdToToggle",
      () => a11y().holdToToggle,
      (holdToToggle) => settings.update({ accessibility: { holdToToggle } }),
    ));
  }
  rows.push(
    percentSlider(ui, {
      labelKey: "engine.settings.gameSpeed",
      min: 50,
      step: 10,
      value: () => a11y().gameSpeed,
      onChange: (gameSpeed) => settings.update({ accessibility: { gameSpeed } }),
      disabled: () => isRoomStatusOnline(room?.status),
      disabledHintKey: "engine.settings.gameSpeed.onlineHint",
    }),
    toggle(
      "engine.settings.jumpAssist",
      () => a11y().jumpAssist,
      (jumpAssist) => settings.update({ accessibility: { jumpAssist } }),
    ),
    toggle(
      "engine.settings.aimAssist",
      () => a11y().aimAssist,
      (aimAssist) => settings.update({ accessibility: { aimAssist } }),
    ),
  );
  return rows;
}

/** Menu repeat delay sliders move in steps of this many milliseconds (TUNED). */
const MENU_REPEAT_DELAY_STEP_MS = 50;
/** Menu repeat interval sliders move in steps of this many milliseconds (TUNED). */
const MENU_REPEAT_INTERVAL_STEP_MS = 20;

/** A slider in whole milliseconds over a setting in seconds. */
function millisecondSlider(
  ui: UiRuntime,
  options: {
    readonly labelKey: string;
    readonly minS: number;
    readonly maxS: number;
    readonly stepMs: number;
    readonly value: () => number;
    readonly onChange: (seconds: number) => void;
  },
): HudWidget {
  return sliderControl(ui, {
    labelKey: options.labelKey,
    min: Math.round(options.minS * 1000),
    max: Math.round(options.maxS * 1000),
    step: options.stepMs,
    value: () => Math.round(options.value() * 1000),
    format: (ms) => ui.localization.t("engine.settings.milliseconds", { value: ms }),
    onChange: (ms) => options.onChange(ms / 1000),
  });
}

/** The M22 rows (§13.6): menu repeat delay and interval. */
function menuRepeatRows(host: SettingsTabHost): HudWidget[] {
  const { ui, settings } = host;
  const a11y = () => settings.value.accessibility;
  return [
    millisecondSlider(ui, {
      labelKey: "engine.settings.menuRepeatDelay",
      minS: SETTINGS_MENU_REPEAT_DELAY_MIN_S,
      maxS: SETTINGS_MENU_REPEAT_DELAY_MAX_S,
      stepMs: MENU_REPEAT_DELAY_STEP_MS,
      value: () => a11y().menuRepeatDelayS,
      onChange: (menuRepeatDelayS) => settings.update({ accessibility: { menuRepeatDelayS } }),
    }),
    millisecondSlider(ui, {
      labelKey: "engine.settings.menuRepeatInterval",
      minS: SETTINGS_MENU_REPEAT_INTERVAL_MIN_S,
      maxS: SETTINGS_MENU_REPEAT_INTERVAL_MAX_S,
      stepMs: MENU_REPEAT_INTERVAL_STEP_MS,
      value: () => a11y().menuRepeatIntervalS,
      onChange: (menuRepeatIntervalS) =>
        settings.update({ accessibility: { menuRepeatIntervalS } }),
    }),
  ];
}
