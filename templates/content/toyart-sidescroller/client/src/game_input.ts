/**
 * The Game's own input Actions, on top of the engine's defaults (`move`, `jump`, `interact` on E,
 * `pause`, ...). The Project Definition passes them to every Game (page and headless tests).
 *
 * @module
 */

import type { InputOptions } from "@toyart/engine";

declare module "@toyart/engine" {
  interface InputActions {
    /** Q / gamepad North: throw the carried toy box. */
    throwToy: true;
    /** R / gamepad L1: drop one marble (in a Room). */
    dropMarble: true;
  }
}

/** The Game's input options: the engine defaults plus `throwToy` and `dropMarble`. */
export const gameInputOptions: InputOptions = {
  actions: {
    throwToy: ["KeyQ", "Gamepad.North"],
    dropMarble: ["KeyR", "Gamepad.L1"],
  },
};
