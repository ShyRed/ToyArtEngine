/**
 * The Controls tab of the settings Screen (M16 contract §17.1): the Binding Preset (a Choice
 * Stepper: "default", the engine's presets and the Game's own), one rebinding row per rebindable
 * Action (`rebind_rows.ts`), Reset all controls, the gamepad Glyph style and the haptics intensity.
 *
 * The Glyph style and haptics write `game.settings.update`. Preset, rebind and reset change the
 * Bindings through `input.bindings` (`applyPreset`, `rebind`, `reset`), which the store writes back
 * as `input.bindings` and `input.preset` (M05 §13.2): applying a preset from a settings patch would
 * only record its name, not its Bindings. Opened by another Local Player (M20), the tab works on that
 * Player's Input: its preset shows from its Bindings, and its changes last for the session.
 *
 * @module
 */

import { BINDING_PRESETS, type Input } from "@toyart/input";
import { choiceStepper, menuList } from "@toyart/ui";
import { rebindRows } from "./rebind_rows.ts";
import {
  joinContent,
  percentSlider,
  type SettingsTabBuilder,
  widgetContent,
} from "./settings_tab.ts";

/** The String Table key of each engine Binding Preset. */
const PRESET_KEYS: Readonly<Record<string, string>> = {
  default: "engine.settings.preset.default",
  keyboardLeftHand: "engine.settings.preset.keyboardLeftHand",
  keyboardRightHand: "engine.settings.preset.keyboardRightHand",
  gamepadLeftHalf: "engine.settings.preset.gamepadLeftHalf",
};

/** "default", the engine presets, then the Game's presets (the input runtime's options). */
export function bindingPresetNames(input: Input): string[] {
  const game = (input as { readonly options?: { readonly presets?: object } }).options?.presets;
  return [...new Set(["default", ...Object.keys(BINDING_PRESETS), ...Object.keys(game ?? {})])];
}

/** Builds the Controls tab. */
export const controlsTab: SettingsTabBuilder = ({ ui, settings, input, bindingsPersist }) => {
  const presets = bindingPresetNames(input);
  const top = widgetContent([
    choiceStepper<string>(ui, {
      labelKey: "engine.settings.bindingPreset",
      choices: presets.map((name) => ({
        value: name,
        key: PRESET_KEYS[name] ?? `engine.settings.preset.${name}`,
      })),
      value: () => bindingsPersist ? settings.value.input.preset : input.bindings.preset,
      onChange: (name) => input.bindings.applyPreset(name),
    }),
  ]);
  const rows = rebindRows(ui, input);
  const bottom = widgetContent([
    menuList(ui, {
      items: [{ id: "reset", labelKey: "engine.settings.resetBindings" }],
      onPress: () => input.bindings.reset(),
    }),
    choiceStepper(ui, {
      labelKey: "engine.settings.glyphStyle",
      choices: [
        { value: "position", key: "engine.settings.glyphStyle.position" },
        { value: "numbered", key: "engine.settings.glyphStyle.numbered" },
      ],
      value: () => settings.value.input.gamepadGlyphs,
      onChange: (gamepadGlyphs) => settings.update({ input: { gamepadGlyphs } }),
    }),
    percentSlider(ui, {
      labelKey: "engine.settings.haptics",
      value: () => settings.value.input.hapticsIntensity,
      onChange: (hapticsIntensity) => settings.update({ input: { hapticsIntensity } }),
    }),
  ]);
  return joinContent([top, rows, bottom]);
};
