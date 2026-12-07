/**
 * The Audio tab of the settings Screen (M16 contract §17.1): one 0–100 % slider per mixer Bus
 * (`audio.volumes.<bus>`, master first) and the mono toggle (`audio.mono`).
 *
 * @module
 */

import { toggleControl } from "@toyart/ui";
import { SETTINGS_BUS_NAMES, type SettingsBusName } from "../../settings/settings_format.ts";
import { percentSlider, type SettingsTabBuilder, widgetContent } from "./settings_tab.ts";

/** The String Table key of each Bus slider. */
const BUS_KEYS: Readonly<Record<SettingsBusName, string>> = {
  master: "engine.settings.bus.master",
  music: "engine.settings.bus.music",
  sfx: "engine.settings.bus.sfx",
  ui: "engine.settings.bus.ui",
  ambience: "engine.settings.bus.ambience",
  voice: "engine.settings.bus.voice",
};

/** Builds the Audio tab. */
export const audioTab: SettingsTabBuilder = ({ ui, settings }) =>
  widgetContent([
    ...SETTINGS_BUS_NAMES.map((bus) =>
      percentSlider(ui, {
        labelKey: BUS_KEYS[bus],
        value: () => settings.value.audio.volumes[bus],
        onChange: (volume) => settings.update({ audio: { volumes: { [bus]: volume } } }),
      })
    ),
    toggleControl(ui, {
      labelKey: "engine.settings.mono",
      value: () => settings.value.audio.mono,
      onChange: (mono) => settings.update({ audio: { mono } }),
    }),
  ]);
