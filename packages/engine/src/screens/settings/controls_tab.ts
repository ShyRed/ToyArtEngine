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
 * Since M18 (§14), while Touch Controls are on screen the tab ends with the touch rows: Customise
 * touch controls (opens `engine.menu.touchLayout`), Mirror, Size (75–150 %) and Opacity
 * (20–100 %), writing `input.touchLayout`.
 *
 * @module
 */

import {
  BINDING_PRESETS,
  type Input,
  TOUCH_SCALE_MAX,
  TOUCH_SCALE_MIN,
  type TouchLayoutSettings,
} from "@toyart/input";
import { choiceStepper, type HudWidget, menuList, toggleControl } from "@toyart/ui";
import { rebindRows } from "./rebind_rows.ts";
import {
  joinContent,
  percentSlider,
  type SettingsTabBuilder,
  type SettingsTabContent,
  type SettingsTabHost,
  touchControlsShown,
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
export const controlsTab: SettingsTabBuilder = (host) => {
  const { ui, settings, input, bindingsPersist } = host;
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
  if (!touchControlsShown(ui)) return joinContent([top, rows, bottom]);
  return joinContent([top, rows, bottom, touchRows(host)]);
};

/**
 * The touch rows (M18 §14), shown while Touch Controls are on screen: Customise touch controls
 * (when the host can open the touch layout Screen), Mirror, Size (75–150 %) and Opacity (20–100 %),
 * each writing `input.touchLayout`.
 */
function touchRows(host: SettingsTabHost): SettingsTabContent {
  const { ui, settings, openTouchLayout } = host;
  const layout = () => settings.value.input.touchLayout;
  const write = (patch: Partial<TouchLayoutSettings>) =>
    settings.update({ input: { touchLayout: { ...layout(), ...patch } } });
  const widgets: HudWidget[] = [];
  if (openTouchLayout !== undefined) {
    widgets.push(menuList(ui, {
      items: [{ id: "customize", labelKey: "engine.settings.customizeTouch" }],
      onPress: () => openTouchLayout(),
    }));
  }
  widgets.push(
    toggleControl(ui, {
      labelKey: "engine.settings.touchMirror",
      value: () => layout().mirrored,
      onChange: (mirrored) => write({ mirrored }),
    }),
    percentSlider(ui, {
      labelKey: "engine.settings.touchSize",
      min: TOUCH_SCALE_MIN * 100,
      max: TOUCH_SCALE_MAX * 100,
      value: () => layout().scale,
      onChange: (scale) => write({ scale }),
    }),
    percentSlider(ui, {
      labelKey: "engine.settings.touchOpacity",
      min: 20,
      value: () => layout().opacity,
      onChange: (opacity) => write({ opacity }),
    }),
  );
  return widgetContent(widgets);
}
