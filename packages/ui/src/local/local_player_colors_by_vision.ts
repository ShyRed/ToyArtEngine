/**
 * Player Colours per Colour Vision Mode (A11Y-02; M18 contract §13.2): one checked set of four
 * colours per mode, so the four Local Players stay apart for Players with that colour vision. Each
 * set keeps OKLab ΔE ≥ 0.15 between every pair with its mode simulated (Machado 2009), ≥ 0.08 with
 * normal vision and ≥ 3:1 against `--toy-color-panel` of both shipped Style Presets
 * (`local_player_colors_by_vision_test.ts`). "off" is {@link LOCAL_PLAYER_COLORS}. Colour is never
 * the only cue: chips, badges and arrows also show the Player number (M20 §10).
 *
 * The UI Theme loads this table when `ui.theme.colorVision` leaves "off" and writes the set as
 * `--toy-player-1..4` on the Overlay root.
 *
 * @module
 */

import type { ColorVisionMode } from "@toyart/style";
import { LOCAL_PLAYER_COLORS } from "./local_player_colors.ts";

/** Four Player Colours, slot order. */
export type PlayerColorSet = readonly [string, string, string, string];

/** The Player Colours of each Colour Vision Mode (TUNED, slot order: red, blue, green, violet). */
export const LOCAL_PLAYER_COLORS_BY_VISION: Readonly<Record<ColorVisionMode, PlayerColorSet>> =
  /* @__PURE__ */ Object.freeze({
    off: LOCAL_PLAYER_COLORS,
    protanopia: Object.freeze(["#B31409", "#405E9D", "#129E1E", "#BF5AF4"] as const),
    deuteranopia: Object.freeze(["#A2130D", "#3F5FA0", "#20A017", "#BE59E4"] as const),
    tritanopia: Object.freeze(["#B3130A", "#405C9D", "#03A121", "#BE59E4"] as const),
  });
