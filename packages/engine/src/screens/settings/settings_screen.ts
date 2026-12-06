/**
 * Default Screen `engine.menu.settings` (M16 contract §17.1, UI-15): a tab strip of the settings
 * tabs; every control writes `game.settings.update(patch)` on change (no Apply button).
 *
 * @module
 */

import { defineScreen, type ScreenDefinition } from "@toyart/ui";

/** One tab of the settings Screen. */
export type SettingsTab = "graphics" | "audio" | "controls" | "accessibility" | "language";

/** The settings Screen: Graphics, Audio, Controls, Accessibility and Language tabs. */
export const SETTINGS_SCREEN: ScreenDefinition = defineScreen({
  name: "engine.menu.settings",
  doc: "The settings Screen: Graphics, Audio, Controls, Accessibility and Language tabs.",
  mount() {
    throw new Error("not implemented: SETTINGS_SCREEN");
  },
});
