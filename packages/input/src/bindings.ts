/**
 * Bindings (INP-01..04): physical controls as plain data.
 *
 * A Binding is a string (`"KeyW"`, `"WASD"`, `"Gamepad.South"`, ...) or a key composite object, so
 * it can be stored in JSON and rebound later. {@link parseBinding} checks untyped values and
 * {@link bindingDimension} tells which kind of input name a Binding can drive.
 *
 * @module
 */

import { didYouMean } from "@toyart/core";
import { inputErrors } from "./input_errors.ts";
import { isKeyCode, KEY_CODES, type KeyCode } from "./key_codes.ts";
import {
  isModifiedKeyBinding,
  type ModifiedKeyBinding,
  shortcutHint,
} from "./bindings/shortcut.ts";

export { isKeyCode, KEY_CODES, type KeyCode } from "./key_codes.ts";

/**
 * A physical control as plain data (persistable for rebinding). Gamepad buttons use positional
 * names (South = bottom face button, standard mapping). Since M05 the D-pad arms and the four
 * half-axes of the left stick are button controls too (`Gamepad.DPadUp`, `Gamepad.LeftStickUp`,
 * ...; contract §8.6), so menus can bind them to Actions.
 */
export type Binding =
  | KeyCode
  /** Since M08 (contract §16.1): a key with modifier prefixes, `"Control+Shift+KeyZ"`. */
  | ModifiedKeyBinding
  | "WASD"
  | "Arrows"
  | `Mouse.${"Left" | "Right" | "Middle" | "Wheel" | "Delta"}`
  | `Gamepad.${
    | "South"
    | "East"
    | "West"
    | "North"
    | "L1"
    | "R1"
    | "L2"
    | "R2"
    | "Select"
    | "Start"
    | "LeftStickPress"
    | "RightStickPress"
    | "LeftStick"
    | "RightStick"
    | "DPad"
    | "DPadUp"
    | "DPadDown"
    | "DPadLeft"
    | "DPadRight"
    | "LeftStickUp"
    | "LeftStickDown"
    | "LeftStickLeft"
    | "LeftStickRight"}`
  | `Touch.${"Stick" | "Drag" | "Pinch" | "ButtonA" | "ButtonB"}`
  /** Since M18 (contract §12.1): the extra touch buttons, the menu button, swipes and the tap. */
  | `Touch.${
    | "ButtonC"
    | "ButtonD"
    | "ButtonE"
    | "ButtonF"
    | "Menu"
    | "SwipeUp"
    | "SwipeDown"
    | "SwipeLeft"
    | "SwipeRight"
    | "Tap"}`
  | {
    readonly composite: "2d";
    readonly up: KeyCode;
    readonly down: KeyCode;
    readonly left: KeyCode;
    readonly right: KeyCode;
  }
  | { readonly composite: "1d"; readonly negative: KeyCode; readonly positive: KeyCode };

/** A Binding's dimension: "button" drives Actions, "1d"/"2d" drive Axes of that dimension. */
export type BindingDimension = "button" | "1d" | "2d";
/** Device kinds of Bindings (the Active Device values without "none"). */
export type BindingDeviceKind = "keyboardMouse" | "gamepad" | "touch";

/** Dimension of every string Binding that is not a KeyCode. */
const DEVICE_BINDING_DIMENSIONS: Readonly<Record<string, BindingDimension>> = {
  "WASD": "2d",
  "Arrows": "2d",
  "Mouse.Left": "button",
  "Mouse.Right": "button",
  "Mouse.Middle": "button",
  "Mouse.Wheel": "1d",
  "Mouse.Delta": "2d",
  "Gamepad.South": "button",
  "Gamepad.East": "button",
  "Gamepad.West": "button",
  "Gamepad.North": "button",
  "Gamepad.L1": "button",
  "Gamepad.R1": "button",
  "Gamepad.L2": "button",
  "Gamepad.R2": "button",
  "Gamepad.Select": "button",
  "Gamepad.Start": "button",
  "Gamepad.LeftStickPress": "button",
  "Gamepad.RightStickPress": "button",
  "Gamepad.LeftStick": "2d",
  "Gamepad.RightStick": "2d",
  "Gamepad.DPad": "2d",
  "Gamepad.DPadUp": "button",
  "Gamepad.DPadDown": "button",
  "Gamepad.DPadLeft": "button",
  "Gamepad.DPadRight": "button",
  "Gamepad.LeftStickUp": "button",
  "Gamepad.LeftStickDown": "button",
  "Gamepad.LeftStickLeft": "button",
  "Gamepad.LeftStickRight": "button",
  "Touch.Stick": "2d",
  "Touch.Drag": "2d",
  "Touch.Pinch": "1d",
  "Touch.ButtonA": "button",
  "Touch.ButtonB": "button",
  "Touch.ButtonC": "button",
  "Touch.ButtonD": "button",
  "Touch.ButtonE": "button",
  "Touch.ButtonF": "button",
  "Touch.Menu": "button",
  "Touch.SwipeUp": "button",
  "Touch.SwipeDown": "button",
  "Touch.SwipeLeft": "button",
  "Touch.SwipeRight": "button",
  "Touch.Tap": "button",
};

/** Every string Binding (keys first), for did-you-mean hints. */
const STRING_BINDINGS: readonly string[] = [
  ...KEY_CODES,
  ...Object.keys(DEVICE_BINDING_DIMENSIONS),
];

/** "button" for Actions; "1d"/"2d" for Axes. Unknown strings throw TAE3002. */
export function bindingDimension(binding: Binding): BindingDimension {
  const parsed = parseBinding(binding);
  if (typeof parsed === "object") return parsed.composite;
  if (isKeyCode(parsed) || isModifiedKeyBinding(parsed)) return "button";
  return DEVICE_BINDING_DIMENSIONS[parsed];
}

/** Checks an untyped value (JSON, automation, URL) and returns it as a Binding. Unknown or malformed values throw TAE3002. */
export function parseBinding(value: unknown): Binding {
  if (typeof value === "string") {
    if (
      isKeyCode(value) || isModifiedKeyBinding(value) ||
      Object.hasOwn(DEVICE_BINDING_DIMENSIONS, value)
    ) {
      return value as Binding;
    }
    throw unknownBinding(value, shortcutHint(value) ?? didYouMean(value, STRING_BINDINGS));
  }
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    const composite = parseComposite(value as Record<string, unknown>);
    if (composite !== undefined) return composite;
  }
  throw unknownBinding(value, []);
}

/** The composite object as a fresh Binding, or undefined when the shape or a key is wrong. */
function parseComposite(value: Record<string, unknown>): Binding | undefined {
  const keys = Object.keys(value).sort().join(",");
  if (value.composite === "2d" && keys === "composite,down,left,right,up") {
    const { up, down, left, right } = value;
    if (isKeyCode(up) && isKeyCode(down) && isKeyCode(left) && isKeyCode(right)) {
      return { composite: "2d", up, down, left, right };
    }
  }
  if (value.composite === "1d" && keys === "composite,negative,positive") {
    const { negative, positive } = value;
    if (isKeyCode(negative) && isKeyCode(positive)) {
      return { composite: "1d", negative, positive };
    }
  }
  return undefined;
}

/** TAE3002 for any value; the value is shown as JSON. */
function unknownBinding(value: unknown, candidates: readonly string[]) {
  return inputErrors.unknownBinding({ binding: describeValue(value), candidates });
}

/** A short, JSON-like description of an untyped value for error messages. */
export function describeValue(value: unknown): string {
  if (value === undefined) return "undefined";
  if (typeof value === "number" || typeof value === "bigint") return String(value);
  if (typeof value === "function" || typeof value === "symbol") return String(value);
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/**
 * Canonical string of a Binding (M05 §8.6): plain ids unchanged; a 2D composite as
 * `"2d:<up>/<down>/<left>/<right>"`, a 1D composite as `"1d:<negative>/<positive>"`. Settings and
 * the Automation API store these strings.
 */
export function formatBinding(binding: Binding): string {
  if (typeof binding === "string") return binding;
  if (binding.composite === "2d") {
    return `2d:${binding.up}/${binding.down}/${binding.left}/${binding.right}`;
  }
  return `1d:${binding.negative}/${binding.positive}`;
}

/** Inverse of {@link formatBinding}; TAE3012 (with did-you-mean) for anything else. */
export function parseBindingString(text: string): Binding {
  if (typeof text === "string") {
    if (
      isKeyCode(text) || isModifiedKeyBinding(text) ||
      Object.hasOwn(DEVICE_BINDING_DIMENSIONS, text)
    ) {
      return text as Binding;
    }
    const composite = /^(1d|2d):(.*)$/.exec(text);
    if (composite !== null) {
      const keys = composite[2].split("/");
      if (composite[1] === "2d" && keys.length === 4 && keys.every(isKeyCode)) {
        const [up, down, left, right] = keys as KeyCode[];
        return { composite: "2d", up, down, left, right };
      }
      if (composite[1] === "1d" && keys.length === 2 && keys.every(isKeyCode)) {
        const [negative, positive] = keys as KeyCode[];
        return { composite: "1d", negative, positive };
      }
    }
  }
  const shown = typeof text === "string" ? text : describeValue(text);
  throw inputErrors.invalidBindingString({
    text: shown,
    candidates: typeof text === "string"
      ? shortcutHint(text) ?? didYouMean(text, STRING_BINDINGS)
      : [],
  });
}

/** Device kind of a Binding: composites, keys and `Mouse.*` are keyboardMouse. */
export function bindingDevice(binding: Binding): BindingDeviceKind {
  if (typeof binding !== "string") return "keyboardMouse";
  if (binding.startsWith("Gamepad.")) return "gamepad";
  if (binding.startsWith("Touch.")) return "touch";
  return "keyboardMouse";
}

/**
 * A Binding as JSON for logs and createGame option errors, where Bindings are written as data
 * (strings as JSON strings, composites as objects). Errors about canonical Binding strings
 * (rebinding, settings, automation) quote {@link formatBinding} instead.
 */
export function bindingForLog(binding: Binding): string {
  return JSON.stringify(binding);
}

/** The canonical string of a Binding in quotes, for errors about rebinding ("2d:KeyI/KeyK/KeyJ/KeyL"). */
export function quotedBinding(binding: Binding): string {
  return JSON.stringify(formatBinding(binding));
}
