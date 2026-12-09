/**
 * The Graphics tab of the settings Screen (M16 contract §17.1, M18 §14): Fullscreen (a toggle,
 * only where `platform.capabilities.fullscreen`; it asks the browser, the press being the user
 * gesture), the Quality Preset (`auto` and every `QUALITY_LEVELS` entry, `ultra` last with the
 * hint `engine.settings.quality.ultraHint` since M21 §3.3; a Choice Stepper writing `quality`), the resolution scale (50–100 % in steps of 5, writing `graphics.resolutionScale`),
 * Dynamic resolution (a toggle writing `graphics.dynamicResolution`) and the frame rate cap
 * (`auto`, `display`, 60, 30; writing `graphics.frameRateCap`). While the Player has not chosen a
 * Quality the stepper shows the renderer's (automatic or its level).
 *
 * @module
 */

import { QUALITY_LEVELS, type QualityLevel } from "@toyart/render";
import { choiceStepper, type HudWidget, toggleControl } from "@toyart/ui";
import { FRAME_RATE_CAPS, type FrameRateCap } from "../../frame_rate/frame_rate_cap.ts";
import { percentSlider, type SettingsTabBuilder, widgetContent } from "./settings_tab.ts";

/** A Quality choice of the stepper. */
type QualityChoice = "auto" | QualityLevel;

/** The Quality choices, in stepper order. */
const QUALITIES: readonly QualityChoice[] = ["auto", ...QUALITY_LEVELS];

/** The String Table key of each Quality choice (`engine.settings.quality.<choice>`). */
function qualityKey(choice: QualityChoice): string {
  return `engine.settings.quality.${choice}`;
}

/** The hint under a Quality choice (M21 §3.3: Ultra is for strong graphics cards). */
const QUALITY_HINT_KEYS: Readonly<Partial<Record<QualityChoice, string>>> = {
  ultra: "engine.settings.quality.ultraHint",
};

/** The String Table key of each frame rate cap. */
const FRAME_RATE_CAP_KEYS: Readonly<Record<FrameRateCap, string>> = {
  auto: "engine.settings.frameRateCap.auto",
  display: "engine.settings.frameRateCap.display",
  "60": "engine.settings.frameRateCap.60",
  "30": "engine.settings.frameRateCap.30",
};

/** Builds the Graphics tab. */
export const graphicsTab: SettingsTabBuilder = ({ ui, settings, renderer, platform }) => {
  const shownQuality = (): QualityChoice => {
    const chosen = settings.value.quality;
    if (chosen !== undefined) return chosen;
    if (renderer === undefined || renderer.autoQuality) return "auto";
    return renderer.quality;
  };
  const widgets: HudWidget[] = [];
  if (platform?.capabilities.fullscreen === true) {
    const fullscreen = platform.fullscreen;
    widgets.push(toggleControl(ui, {
      labelKey: "engine.settings.fullscreen",
      value: () => fullscreen.active,
      onChange: (on) => void (on ? fullscreen.request() : fullscreen.exit()),
    }));
  }
  widgets.push(
    choiceStepper(ui, {
      labelKey: "engine.settings.quality",
      choices: QUALITIES.map((value) => ({
        value,
        key: qualityKey(value),
        hintKey: QUALITY_HINT_KEYS[value],
      })),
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
    toggleControl(ui, {
      labelKey: "engine.settings.dynamicResolution",
      value: () => settings.value.graphics.dynamicResolution,
      onChange: (dynamicResolution) => settings.update({ graphics: { dynamicResolution } }),
    }),
    choiceStepper<FrameRateCap>(ui, {
      labelKey: "engine.settings.frameRateCap",
      choices: FRAME_RATE_CAPS.map((value) => ({ value, key: FRAME_RATE_CAP_KEYS[value] })),
      value: () => settings.value.graphics.frameRateCap,
      onChange: (frameRateCap) => settings.update({ graphics: { frameRateCap } }),
      wrap: false,
    }),
  );
  return widgetContent(widgets);
};
