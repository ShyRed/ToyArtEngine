/**
 * The Accessibility tab of the settings Screen (M16 contract §17.1): reduce motion (follow the
 * system, on, off), readable font, camera shake (0–100 %), subtitles, captions, subtitle size,
 * subtitle background (0–100 %), Sound Cue Indicators and the UI Theme ("style" or a registered
 * Style Preset). Each control writes its `accessibility.*` field (the UI Theme writes `theme`).
 *
 * @module
 */

import { choiceStepper, toggleControl } from "@toyart/ui";
import { SUBTITLE_SIZES } from "../../settings/settings_format.ts";
import { percentSlider, type SettingsTabBuilder, widgetContent } from "./settings_tab.ts";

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
export const accessibilityTab: SettingsTabBuilder = ({ ui, settings }) => {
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
  return widgetContent(widgets);
};
