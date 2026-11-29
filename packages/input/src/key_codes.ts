/**
 * Key codes (INP-01): the layout-independent physical keys (`KeyboardEvent.code`) a Binding may
 * name, as a type, the full list and a guard. Split from `bindings.ts` (DEV-06), which re-exports
 * all three.
 *
 * @module
 */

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
  | "Backquote"
  // Since M05 (contract §8.6): punctuation, editing keys and the numpad.
  | "Comma"
  | "Period"
  | "Slash"
  | "Semicolon"
  | "Quote"
  | "BracketLeft"
  | "BracketRight"
  | "Backslash"
  | "IntlBackslash"
  | "CapsLock"
  | "Insert"
  | "Delete"
  | "Home"
  | "End"
  | "PageUp"
  | "PageDown"
  | `Numpad${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`
  | "NumpadAdd"
  | "NumpadSubtract"
  | "NumpadMultiply"
  | "NumpadDivide"
  | "NumpadDecimal"
  | "NumpadEnter";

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
  "Comma",
  "Period",
  "Slash",
  "Semicolon",
  "Quote",
  "BracketLeft",
  "BracketRight",
  "Backslash",
  "IntlBackslash",
  "CapsLock",
  "Insert",
  "Delete",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  ...DIGITS.map((digit) => `Numpad${digit}` as KeyCode),
  "NumpadAdd",
  "NumpadSubtract",
  "NumpadMultiply",
  "NumpadDivide",
  "NumpadDecimal",
  "NumpadEnter",
];

const KEY_CODE_SET: ReadonlySet<string> = new Set(KEY_CODES);

/** True for a KeyboardEvent.code value in the {@link KeyCode} union. */
export function isKeyCode(value: unknown): value is KeyCode {
  return typeof value === "string" && KEY_CODE_SET.has(value);
}
