/**
 * The Game's own input Actions, on top of the engine's defaults (`move`, `jump`, `interact` on E,
 * `pause`, ...). The Project Definition passes them to every Game (page and headless tests).
 *
 * On a touch screen every one of them has a button: A jumps, B grabs (`interact`), C throws and D
 * drops a marble. The engine's default Touch Layouts have buttons A, B and C;
 * {@link gameTouchLayouts} adds D.
 *
 * @module
 */

import {
  DEFAULT_TOUCH_LAYOUTS,
  type InputOptions,
  type Perspective,
  type TouchLayoutDefinition,
} from "@toyart/engine";

declare module "@toyart/engine" {
  interface InputActions {
    /** Q / gamepad North / touch button C: throw the carried toy box. */
    throwToy: true;
    /** R / gamepad L1 / touch button D: drop one marble (in a Room). */
    dropMarble: true;
  }
}

/** The default Touch Layout of every Perspective plus button D (`dropMarble`). */
export const gameTouchLayouts: Readonly<Record<Perspective, TouchLayoutDefinition>> = {
  sideScroller: withButtonD(DEFAULT_TOUCH_LAYOUTS.sideScroller),
  topDown: withButtonD(DEFAULT_TOUCH_LAYOUTS.topDown),
  full3d: withButtonD(DEFAULT_TOUCH_LAYOUTS.full3d),
};

/** The Game's input options: the engine defaults plus `throwToy` and `dropMarble`. */
export const gameInputOptions: InputOptions = {
  actions: {
    throwToy: ["KeyQ", "Gamepad.North", "Touch.ButtonC"],
    dropMarble: ["KeyR", "Gamepad.L1", "Touch.ButtonD"],
  },
  touchLayouts: gameTouchLayouts,
};

function withButtonD(layout: TouchLayoutDefinition): TouchLayoutDefinition {
  return {
    controls: [
      ...layout.controls,
      { id: "buttonD", kind: "button", x: 0.92, y: 0.6, sizeRem: 4.5, binding: "Touch.ButtonD" },
    ],
  };
}
