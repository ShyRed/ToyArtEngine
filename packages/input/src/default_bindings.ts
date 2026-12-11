/**
 * Input options, the default Bindings and the built-in Binding Contexts (M05 contract §8.1, §8.2).
 *
 * Every Action and Axis belongs to exactly one Binding Context: the six menu Actions to "menu",
 * everything no other context lists to "gameplay" (the bottom of the stack). "blocked" owns
 * nothing and hides everything below it (dev console, Binding capture); "editor" (reserved: a Game
 * may not define it) owns the editor Actions of M08 §16.2.
 *
 * @module
 */

import type { Binding } from "./bindings.ts";
import { BINDING_PRESETS, type BindingPreset } from "./bindings/binding_presets.ts";
import type { BindingContextDefinition } from "./contexts/context_definitions.ts";
import type { Perspective } from "@toyart/core";
import type { ActionName, AxisName, InputAxes } from "./input_names.ts";
import type { TouchLayoutDefinition } from "./touch/touch_layout.ts";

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
  /**
   * Since M18 (§12.2): Touch Layouts that replace `DEFAULT_TOUCH_LAYOUTS` per Perspective
   * (checked by `validateTouchLayout`, TAE3021).
   */
  readonly touchLayouts?: Partial<Readonly<Record<Perspective, TouchLayoutDefinition>>>;
  /**
   * Since M18 (§13.6): button Actions that the hold-to-toggle setting turns into toggles (a press
   * flips the held state). A name that is not a button Action is TAE3022.
   */
  readonly toggleActions?: readonly ActionName[];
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

/**
 * The editor Actions and their default Bindings (M08 contract §16.2; the Workspace Layout switches
 * of M22 §7.2), context "editor". Modifier
 * prefixes follow §16.1 (`bindings/shortcut.ts`).
 */
export const EDITOR_DEFAULT_BINDINGS: {
  readonly editorUndo: ["Control+KeyZ"];
  readonly editorRedo: ["Control+Shift+KeyZ", "Control+KeyY"];
  readonly editorSave: ["Control+KeyS"];
  readonly editorDelete: ["Delete"];
  readonly editorDuplicate: ["Control+KeyD"];
  readonly editorFocus: ["KeyF"];
  readonly editorPalette: ["Control+KeyK"];
  readonly editorSelectAll: ["Control+KeyA"];
  readonly editorPlay: ["Control+KeyP"];
  readonly editorPlayHere: ["Control+Shift+KeyP"];
  readonly editorToolSelect: ["KeyQ"];
  readonly editorToolMove: ["KeyW"];
  readonly editorToolRotate: ["KeyE"];
  readonly editorToolScale: ["KeyR"];
  readonly editorToggleSpace: ["KeyX"];
  readonly editorToggleSnap: ["KeyG"];
  readonly editorRename: ["F2"];
  readonly editorDeselect: ["Escape"];
  readonly editorWorkspaceLevel: ["Control+Digit1"];
  readonly editorWorkspaceTerrain: ["Control+Digit2"];
  readonly editorWorkspaceDebug: ["Control+Digit3"];
} = {
  editorUndo: ["Control+KeyZ"],
  editorRedo: ["Control+Shift+KeyZ", "Control+KeyY"],
  editorSave: ["Control+KeyS"],
  editorDelete: ["Delete"],
  editorDuplicate: ["Control+KeyD"],
  editorFocus: ["KeyF"],
  editorPalette: ["Control+KeyK"],
  editorSelectAll: ["Control+KeyA"],
  editorPlay: ["Control+KeyP"],
  editorPlayHere: ["Control+Shift+KeyP"],
  editorToolSelect: ["KeyQ"],
  editorToolMove: ["KeyW"],
  editorToolRotate: ["KeyE"],
  editorToolScale: ["KeyR"],
  editorToggleSpace: ["KeyX"],
  editorToggleSnap: ["KeyG"],
  editorRename: ["F2"],
  editorDeselect: ["Escape"],
  // M22 §7.2 (TUNED): switch to the built-in Workspace Layouts `level`, `terrain` and `debug`.
  editorWorkspaceLevel: ["Control+Digit1"],
  editorWorkspaceTerrain: ["Control+Digit2"],
  editorWorkspaceDebug: ["Control+Digit3"],
};

/** The editor Action names, in the order of {@link EDITOR_DEFAULT_BINDINGS} (context "editor"). */
export const EDITOR_ACTIONS: readonly (keyof typeof EDITOR_DEFAULT_BINDINGS)[] =
  /* @__PURE__ */ Object.freeze(
    Object.keys(EDITOR_DEFAULT_BINDINGS) as (keyof typeof EDITOR_DEFAULT_BINDINGS)[],
  );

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
      "The editor Actions while Edit Mode is active (M08 §16.2); reserved, a Game may not define it.",
    actions: EDITOR_ACTIONS,
    below: "block",
  },
};

/**
 * The default Bindings for `jump`, `interact`, `dash` (since M02), `pause` and the six menu
 * Actions (since M05), the editor Actions (since M08), `move`, `look` and `zoom`, plus the
 * built-in contexts and the Binding Presets.
 */
export const defaultInputOptions: {
  readonly actions: typeof EDITOR_DEFAULT_BINDINGS & {
    jump: ["Space", "Gamepad.South", "Touch.ButtonA"];
    interact: ["KeyE", "Gamepad.West", "Touch.ButtonB"];
    dash: ["ShiftLeft", "ShiftRight", "Gamepad.R1"];
    pause: ["Escape", "Gamepad.Start", "Touch.Menu"];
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
    pause: ["Escape", "Gamepad.Start", "Touch.Menu"],
    menuUp: ["ArrowUp", "KeyW", "Gamepad.DPadUp", "Gamepad.LeftStickUp"],
    menuDown: ["ArrowDown", "KeyS", "Gamepad.DPadDown", "Gamepad.LeftStickDown"],
    menuLeft: ["ArrowLeft", "KeyA", "Gamepad.DPadLeft", "Gamepad.LeftStickLeft"],
    menuRight: ["ArrowRight", "KeyD", "Gamepad.DPadRight", "Gamepad.LeftStickRight"],
    menuConfirm: ["Enter", "Space", "Gamepad.South"],
    menuBack: ["Escape", "Backspace", "Gamepad.East", "Gamepad.Start"],
    ...EDITOR_DEFAULT_BINDINGS,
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
