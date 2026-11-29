/**
 * Input options, the default Bindings and the built-in Binding Contexts (M05 contract §8.1, §8.2).
 *
 * Every Action and Axis belongs to exactly one Binding Context: the six menu Actions to "menu",
 * everything no other context lists to "gameplay" (the bottom of the stack). "blocked" owns
 * nothing and hides everything below it (dev console, Binding capture); "editor" is reserved for
 * the M08 editor.
 *
 * @module
 */

import type { Binding } from "./bindings.ts";
import { BINDING_PRESETS, type BindingPreset } from "./bindings/binding_presets.ts";
import type { BindingContextDefinition } from "./contexts/context_definitions.ts";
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
  /** A release within this many seconds of the press is a tap. Default 0.2 (0.01..2, else TAE3005). */
  readonly tapSeconds?: number;
  /** Two taps whose presses are at most this far apart are a double tap. Default 0.3 (0.01..2, else TAE3005). */
  readonly doubleTapSeconds?: number;
  /**
   * Binding Contexts by name (camelCase). Merged over the defaults per name: a Game's `actions`/`axes`
   * are appended to the default context's lists; `below` replaces. "gameplay" may only set `doc`
   * (it owns every Action and Axis no other context lists). Since M05.
   */
  readonly contexts?: { readonly [name: string]: BindingContextDefinition };
  /** Binding Presets by name, merged over BINDING_PRESETS (M05 §8.5). */
  readonly presets?: { readonly [name: string]: BindingPreset };
}

/** The six engine menu Actions, in declaration order (context "menu"). */
export const MENU_ACTIONS = [
  "menuUp",
  "menuDown",
  "menuLeft",
  "menuRight",
  "menuConfirm",
  "menuBack",
] as const;

/** The built-in Binding Contexts (M05 §8.2); a Game's `contexts` merge over them per name. */
export const DEFAULT_BINDING_CONTEXTS: Readonly<Record<string, BindingContextDefinition>> = {
  gameplay: {
    doc: "The bottom of the stack: owns every Action and Axis no other context lists.",
  },
  menu: {
    doc: "Menu Screens: the six menu Actions; hides gameplay while on top.",
    actions: MENU_ACTIONS,
    below: "block",
  },
  blocked: {
    doc: "Owns nothing and hides everything below (dev console, Binding capture, loading screen).",
    below: "block",
  },
  editor: {
    doc:
      "Reserved for the M08 editor while edit mode has keyboard focus; a Game may not define it.",
    below: "block",
  },
};

/**
 * The default Bindings for `jump`, `interact`, `dash` (since M02), `pause` and the six menu
 * Actions (since M05), `move`, `look` and `zoom`, plus the built-in contexts and the Binding
 * Presets.
 */
export const defaultInputOptions: {
  readonly actions: {
    jump: ["Space", "Gamepad.South", "Touch.ButtonA"];
    interact: ["KeyE", "Gamepad.West", "Touch.ButtonB"];
    dash: ["ShiftLeft", "ShiftRight", "Gamepad.R1"];
    pause: ["Escape", "Gamepad.Start"];
    menuUp: ["ArrowUp", "KeyW", "Gamepad.DPadUp", "Gamepad.LeftStickUp"];
    menuDown: ["ArrowDown", "KeyS", "Gamepad.DPadDown", "Gamepad.LeftStickDown"];
    menuLeft: ["ArrowLeft", "KeyA", "Gamepad.DPadLeft", "Gamepad.LeftStickLeft"];
    menuRight: ["ArrowRight", "KeyD", "Gamepad.DPadRight", "Gamepad.LeftStickRight"];
    menuConfirm: ["Enter", "Space", "Gamepad.South"];
    menuBack: ["Escape", "Backspace", "Gamepad.East", "Gamepad.Start"];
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
  readonly contexts: Readonly<Record<string, BindingContextDefinition>>;
  readonly presets: Readonly<Record<string, BindingPreset>>;
} = {
  actions: {
    jump: ["Space", "Gamepad.South", "Touch.ButtonA"],
    interact: ["KeyE", "Gamepad.West", "Touch.ButtonB"],
    dash: ["ShiftLeft", "ShiftRight", "Gamepad.R1"],
    pause: ["Escape", "Gamepad.Start"],
    menuUp: ["ArrowUp", "KeyW", "Gamepad.DPadUp", "Gamepad.LeftStickUp"],
    menuDown: ["ArrowDown", "KeyS", "Gamepad.DPadDown", "Gamepad.LeftStickDown"],
    menuLeft: ["ArrowLeft", "KeyA", "Gamepad.DPadLeft", "Gamepad.LeftStickLeft"],
    menuRight: ["ArrowRight", "KeyD", "Gamepad.DPadRight", "Gamepad.LeftStickRight"],
    menuConfirm: ["Enter", "Space", "Gamepad.South"],
    menuBack: ["Escape", "Backspace", "Gamepad.East", "Gamepad.Start"],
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
  contexts: DEFAULT_BINDING_CONTEXTS,
  presets: BINDING_PRESETS,
};
