/**
 * The Game's own input Actions, on top of the engine's defaults (`move`, `jump`, `interact` on E,
 * `dash` on Shift, `pause`, ...). The Project Definition passes them to every Game (page and
 * headless tests).
 *
 * In Build Mode the Gameplay Kit reads the engine's Actions: `interact` places, `dash` removes,
 * `menuLeft` / `menuRight` pick a palette entry and the mouse wheel (`zoom`) turns the piece.
 *
 * On a touch screen every one of them has a button: A jumps, B interacts (places), C enters or
 * leaves Build Mode, D dashes (removes), E picks the next palette entry, and a pinch turns the
 * piece. The engine's default Touch Layouts have buttons A, B and C; {@link gameTouchLayouts} adds
 * D and E.
 *
 * @module
 */

import {
  DEFAULT_TOUCH_LAYOUTS,
  defaultInputOptions,
  type InputOptions,
  type Perspective,
  type TouchLayoutDefinition,
} from "@toyart/engine";

declare module "@toyart/engine" {
  interface InputActions {
    /** B / gamepad North / touch button C: enter or leave Build Mode. */
    toggleBuild: true;
  }
}

/**
 * The default Touch Layout of every Perspective plus button D (`dash`, removes in Build Mode) and
 * button E (`menuRight`, the next palette entry), beside the default buttons A, B and C.
 */
export const gameTouchLayouts: Readonly<Record<Perspective, TouchLayoutDefinition>> = {
  sideScroller: withBuildButtons(DEFAULT_TOUCH_LAYOUTS.sideScroller),
  topDown: withBuildButtons(DEFAULT_TOUCH_LAYOUTS.topDown),
  full3d: withBuildButtons(DEFAULT_TOUCH_LAYOUTS.full3d),
};

/** The Game's input options: the engine defaults plus `toggleBuild`, all reachable by touch. */
export const gameInputOptions: InputOptions = {
  actions: {
    toggleBuild: ["KeyB", "Gamepad.North", "Touch.ButtonC"],
    // `actions` replaces an Action's Bindings, so these keep the engine's defaults.
    dash: [...defaultInputOptions.actions.dash, "Touch.ButtonD"],
    menuRight: [...defaultInputOptions.actions.menuRight, "Touch.ButtonE"],
  },
  touchLayouts: gameTouchLayouts,
};

function withBuildButtons(layout: TouchLayoutDefinition): TouchLayoutDefinition {
  return {
    controls: [
      ...layout.controls,
      { id: "buttonD", kind: "button", x: 0.92, y: 0.6, sizeRem: 4.5, binding: "Touch.ButtonD" },
      {
        id: "buttonE",
        kind: "button",
        x: 0.66,
        y: 0.72,
        sizeRem: 4.5,
        binding: "Touch.ButtonE",
        labelKey: "touch.nextPiece",
      },
    ],
  };
}
