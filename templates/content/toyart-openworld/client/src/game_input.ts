/**
 * The Game's own input Actions, on top of the engine's defaults (`move`, `jump`, `interact` on E,
 * `dash` on Shift, `pause`, ...). The Project Definition passes them to every Game (page and
 * headless tests).
 *
 * In Build Mode the Gameplay Kit reads the engine's Actions: `interact` places, `dash` removes,
 * `menuLeft` / `menuRight` pick a palette entry and the mouse wheel (`zoom`) turns the piece.
 *
 * @module
 */

import type { InputOptions } from "@toyart/engine";

declare module "@toyart/engine" {
  interface InputActions {
    /** B / gamepad North: enter or leave Build Mode. */
    toggleBuild: true;
  }
}

/** The Game's input options: the engine defaults plus `toggleBuild`. */
export const gameInputOptions: InputOptions = {
  actions: {
    toggleBuild: ["KeyB", "Gamepad.North"],
  },
};
