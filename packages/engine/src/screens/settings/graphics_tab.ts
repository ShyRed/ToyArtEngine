/**
 * The Graphics tab of the settings Screen (M16 contract §17.1): the Quality Preset (`auto`, `low`,
 * `medium`, `high`; a Choice Stepper writing `quality`) and the resolution scale (50–100 % in steps
 * of 5, a slider writing `graphics.resolutionScale`, applied to `renderer.resolutionScale`). While
 * the Player has not chosen a Quality the stepper shows the renderer's (automatic or its level).
 *
 * @module
 */

import { choiceStepper } from "@toyart/ui";
import { percentSlider, type SettingsTabBuilder, widgetContent } from "./settings_tab.ts";

/** The Quality choices, in stepper order. */
const QUALITIES = ["auto", "low", "medium", "high"] as const;

/** The String Table key of each Quality choice. */
const QUALITY_KEYS: Readonly<Record<typeof QUALITIES[number], string>> = {
  auto: "engine.settings.quality.auto",
  low: "engine.settings.quality.low",
  medium: "engine.settings.quality.medium",
  high: "engine.settings.quality.high",
};

/** Builds the Graphics tab. */
export const graphicsTab: SettingsTabBuilder = ({ ui, settings, renderer }) => {
  const shownQuality = (): typeof QUALITIES[number] => {
    const chosen = settings.value.quality;
    if (chosen !== undefined) return chosen;
    if (renderer === undefined || renderer.autoQuality) return "auto";
    return renderer.quality;
  };
  return widgetContent([
    choiceStepper(ui, {
      labelKey: "engine.settings.quality",
      choices: QUALITIES.map((value) => ({ value, key: QUALITY_KEYS[value] })),
      value: shownQuality,
      onChange: (quality) => settings.update({ quality }),
      wrap: false,
    }),
    percentSlider(ui, {
      labelKey: "engine.settings.resolutionScale",
      min: 50,
      value: () => settings.value.graphics.resolutionScale,
      onChange: (resolutionScale) => settings.update({ graphics: { resolutionScale } }),
    }),
  ]);
};
