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

/** Layout-independent physical key (KeyboardEvent.code). */
export type KeyCode =
  | `Key${
    | "A"
    | "B"
    | "C"
    | "D"
    | "E"
    | "F"
    | "G"
    | "H"
    | "I"
    | "J"
    | "K"
    | "L"
    | "M"
    | "N"
    | "O"
    | "P"
    | "Q"
    | "R"
    | "S"
    | "T"
    | "U"
    | "V"
    | "W"
    | "X"
    | "Y"
    | "Z"}`
  | `Digit${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`
  | `F${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12}`
  | "Space"
  | "Enter"
  | "Escape"
  | "Tab"
  | "Backspace"
  | "ShiftLeft"
  | "ShiftRight"
  | "ControlLeft"
  | "ControlRight"
  | "AltLeft"
  | "AltRight"
  | "ArrowUp"
  | "ArrowDown"
  | "ArrowLeft"
  | "ArrowRight"
  | "Minus"
  | "Equal"
  | "Backquote";

/**
 * A physical control as plain data (persistable for rebinding later). Gamepad buttons use positional
 * names (South = bottom face button, standard mapping).
 */
export type Binding =
  | KeyCode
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
    | "DPad"}`
  | `Touch.${"Stick" | "Drag" | "Pinch" | "ButtonA" | "ButtonB"}`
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

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
const DIGITS = "0123456789".split("");
const FUNCTION_KEYS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

/** Every KeyCode, in the order of the union above. */
export const KEY_CODES: readonly KeyCode[] = [
  ...LETTERS.map((letter) => `Key${letter}` as KeyCode),
  ...DIGITS.map((digit) => `Digit${digit}` as KeyCode),
  ...FUNCTION_KEYS.map((n) => `F${n}` as KeyCode),
  "Space",
  "Enter",
  "Escape",
  "Tab",
  "Backspace",
  "ShiftLeft",
  "ShiftRight",
  "ControlLeft",
  "ControlRight",
  "AltLeft",
  "AltRight",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Minus",
  "Equal",
  "Backquote",
];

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
  "Touch.Stick": "2d",
  "Touch.Drag": "2d",
  "Touch.Pinch": "1d",
  "Touch.ButtonA": "button",
  "Touch.ButtonB": "button",
};

const KEY_CODE_SET: ReadonlySet<string> = new Set(KEY_CODES);
/** Every string Binding (keys first), for did-you-mean hints. */
const STRING_BINDINGS: readonly string[] = [
  ...KEY_CODES,
  ...Object.keys(DEVICE_BINDING_DIMENSIONS),
];

/** True for a KeyboardEvent.code value in the {@link KeyCode} union. */
export function isKeyCode(value: unknown): value is KeyCode {
  return typeof value === "string" && KEY_CODE_SET.has(value);
}

/** "button" for Actions; "1d"/"2d" for Axes. Unknown strings throw TAE3002. */
export function bindingDimension(binding: Binding): BindingDimension {
  const parsed = parseBinding(binding);
  if (typeof parsed === "object") return parsed.composite;
  if (KEY_CODE_SET.has(parsed)) return "button";
  return DEVICE_BINDING_DIMENSIONS[parsed];
}

/** Checks an untyped value (JSON, automation, URL) and returns it as a Binding. Unknown or malformed values throw TAE3002. */
export function parseBinding(value: unknown): Binding {
  if (typeof value === "string") {
    if (KEY_CODE_SET.has(value) || Object.hasOwn(DEVICE_BINDING_DIMENSIONS, value)) {
      return value as Binding;
    }
    throw unknownBinding(value, didYouMean(value, STRING_BINDINGS));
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

/** A Binding as text for error messages and logs: strings as JSON strings, composites as JSON. */
export function bindingToString(binding: Binding): string {
  return JSON.stringify(binding);
}
