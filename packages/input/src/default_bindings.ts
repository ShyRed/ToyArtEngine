/**
 * Input options and the default Bindings. M01 has one implicit Binding Context, "gameplay"; the
 * stack arrives in M05.
 *
 * @module
 */

import type { Binding } from "./bindings.ts";
import type { ActionName, AxisName, InputAxes } from "./input_names.ts";

/** Input configuration a Game passes to createGame({ input }). */
export interface InputOptions {
  /** Merged over the defaults per name; `[]` unbinds. Every binding must be "button" (TAE3003). */
  readonly actions?: { readonly [A in ActionName]?: readonly Binding[] };
  /** Merged over the defaults per name; `dimension` must match InputAxes and every binding (TAE3003). */
  readonly axes?: {
    readonly [X in AxisName]?: {
      readonly dimension: InputAxes[X];
      readonly bindings: readonly Binding[];
    };
  };
  /** Radial stick deadzone, rescaled. Default 0.15. */
  readonly deadzone?: number;
  /** On-screen touch buttons in the Overlay. Default "auto" (shown on touch devices). */
  readonly touchControls?: "auto" | "on" | "off";
  /** INP-01 pointer lock: "onClick" requests it on a canvas click (Escape releases). Default "off". */
  readonly pointerLock?: "off" | "onClick";
}

/** The default Bindings for `jump`, `interact`, `move`, `look` and `zoom`. */
export const defaultInputOptions: {
  readonly actions: {
    jump: ["Space", "Gamepad.South", "Touch.ButtonA"];
    interact: ["KeyE", "Gamepad.West", "Touch.ButtonB"];
  };
  readonly axes: {
    move: {
      dimension: "2d";
      bindings: ["WASD", "Arrows", "Gamepad.LeftStick", "Gamepad.DPad", "Touch.Stick"];
    };
    look: { dimension: "2d"; bindings: ["Mouse.Delta", "Gamepad.RightStick", "Touch.Drag"] };
    zoom: {
      dimension: "1d";
      bindings: [
        "Mouse.Wheel",
        { composite: "1d"; negative: "Minus"; positive: "Equal" },
        "Touch.Pinch",
      ];
    };
  };
} = {
  actions: {
    jump: ["Space", "Gamepad.South", "Touch.ButtonA"],
    interact: ["KeyE", "Gamepad.West", "Touch.ButtonB"],
  },
  axes: {
    move: {
      dimension: "2d",
      bindings: ["WASD", "Arrows", "Gamepad.LeftStick", "Gamepad.DPad", "Touch.Stick"],
    },
    look: { dimension: "2d", bindings: ["Mouse.Delta", "Gamepad.RightStick", "Touch.Drag"] },
    zoom: {
      dimension: "1d",
      bindings: [
        "Mouse.Wheel",
        { composite: "1d", negative: "Minus", positive: "Equal" },
        "Touch.Pinch",
      ],
    },
  },
};
