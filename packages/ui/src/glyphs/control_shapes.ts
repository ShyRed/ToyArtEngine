/**
 * What every control looks like, abstractly (INP-08, M05 contract §9.3): one entry per non-composite
 * control id, keyed by the `Binding` union so the type checker fails when input adds a control the
 * Glyphs do not know. Gamepad controls are described by **position** only (south, left bumper,
 * right center button, ...), never by a vendor's letters, shapes or colours. `default_glyphs.ts`
 * turns these entries into drawable Glyphs.
 *
 * @module
 */

import type { Binding, ModifiedKeyBinding } from "@toyart/input";

/**
 * Every non-composite control id. Modifier chords (`"Control+KeyZ"`, M08 §16.1) are a key plus
 * modifiers, not a control of their own: menus show them with `shortcutLabel`.
 */
export type ControlId = Exclude<Extract<Binding, string>, ModifiedKeyBinding>;
/** A face-button position. */
export type FacePosition = "south" | "east" | "west" | "north";
/** A direction of an arm, a stick half or an arrow key. */
export type Direction = "up" | "down" | "left" | "right";
/** A side of the pad (bumpers, triggers, sticks, center buttons). */
export type PadSide = "left" | "right";

/** The abstract look of one control. */
export type ControlShape =
  /** A keycap; `char` is the code's own character for character keys (named keys have none). */
  | { readonly kind: "key"; readonly char?: string }
  | { readonly kind: "arrowKey"; readonly direction: Direction }
  | { readonly kind: "cluster"; readonly keys: "WASD" | "Arrows" }
  | {
    readonly kind: "mouse";
    readonly part: "left" | "right" | "middle" | "wheel" | "motion";
  }
  | { readonly kind: "face"; readonly position: FacePosition }
  | { readonly kind: "bumper"; readonly side: PadSide }
  | { readonly kind: "trigger"; readonly side: PadSide }
  | { readonly kind: "center"; readonly side: PadSide }
  | { readonly kind: "stick"; readonly side: PadSide; readonly detail: Direction | "press" | "any" }
  | { readonly kind: "dpad"; readonly arm: Direction | "any" }
  | { readonly kind: "touch"; readonly part: TouchPart };

/** The touch controls (M01; the buttons C-F, menu, swipes and tap since M18 §12.1). */
export type TouchPart =
  | "stick"
  | "drag"
  | "pinch"
  | `button${"A" | "B" | "C" | "D" | "E" | "F"}`
  | "menu"
  | `swipe${"Up" | "Down" | "Left" | "Right"}`
  | "tap";

/** The abstract look of every non-composite control id. */
export const CONTROL_SHAPES: Readonly<Record<ControlId, ControlShape>> = {
  KeyA: { kind: "key", char: "A" },
  KeyB: { kind: "key", char: "B" },
  KeyC: { kind: "key", char: "C" },
  KeyD: { kind: "key", char: "D" },
  KeyE: { kind: "key", char: "E" },
  KeyF: { kind: "key", char: "F" },
  KeyG: { kind: "key", char: "G" },
  KeyH: { kind: "key", char: "H" },
  KeyI: { kind: "key", char: "I" },
  KeyJ: { kind: "key", char: "J" },
  KeyK: { kind: "key", char: "K" },
  KeyL: { kind: "key", char: "L" },
  KeyM: { kind: "key", char: "M" },
  KeyN: { kind: "key", char: "N" },
  KeyO: { kind: "key", char: "O" },
  KeyP: { kind: "key", char: "P" },
  KeyQ: { kind: "key", char: "Q" },
  KeyR: { kind: "key", char: "R" },
  KeyS: { kind: "key", char: "S" },
  KeyT: { kind: "key", char: "T" },
  KeyU: { kind: "key", char: "U" },
  KeyV: { kind: "key", char: "V" },
  KeyW: { kind: "key", char: "W" },
  KeyX: { kind: "key", char: "X" },
  KeyY: { kind: "key", char: "Y" },
  KeyZ: { kind: "key", char: "Z" },
  Digit0: { kind: "key", char: "0" },
  Digit1: { kind: "key", char: "1" },
  Digit2: { kind: "key", char: "2" },
  Digit3: { kind: "key", char: "3" },
  Digit4: { kind: "key", char: "4" },
  Digit5: { kind: "key", char: "5" },
  Digit6: { kind: "key", char: "6" },
  Digit7: { kind: "key", char: "7" },
  Digit8: { kind: "key", char: "8" },
  Digit9: { kind: "key", char: "9" },
  F1: { kind: "key" },
  F2: { kind: "key" },
  F3: { kind: "key" },
  F4: { kind: "key" },
  F5: { kind: "key" },
  F6: { kind: "key" },
  F7: { kind: "key" },
  F8: { kind: "key" },
  F9: { kind: "key" },
  F10: { kind: "key" },
  F11: { kind: "key" },
  F12: { kind: "key" },
  Space: { kind: "key" },
  Enter: { kind: "key" },
  Escape: { kind: "key" },
  Tab: { kind: "key" },
  Backspace: { kind: "key" },
  ShiftLeft: { kind: "key" },
  ShiftRight: { kind: "key" },
  ControlLeft: { kind: "key" },
  ControlRight: { kind: "key" },
  AltLeft: { kind: "key" },
  AltRight: { kind: "key" },
  ArrowUp: { kind: "arrowKey", direction: "up" },
  ArrowDown: { kind: "arrowKey", direction: "down" },
  ArrowLeft: { kind: "arrowKey", direction: "left" },
  ArrowRight: { kind: "arrowKey", direction: "right" },
  Minus: { kind: "key", char: "-" },
  Equal: { kind: "key", char: "=" },
  Backquote: { kind: "key", char: "`" },
  Comma: { kind: "key", char: "," },
  Period: { kind: "key", char: "." },
  Slash: { kind: "key", char: "/" },
  Semicolon: { kind: "key", char: ";" },
  Quote: { kind: "key", char: "'" },
  BracketLeft: { kind: "key", char: "[" },
  BracketRight: { kind: "key", char: "]" },
  Backslash: { kind: "key", char: "\\" },
  IntlBackslash: { kind: "key", char: "\\" },
  CapsLock: { kind: "key" },
  Insert: { kind: "key" },
  Delete: { kind: "key" },
  Home: { kind: "key" },
  End: { kind: "key" },
  PageUp: { kind: "key" },
  PageDown: { kind: "key" },
  Numpad0: { kind: "key" },
  Numpad1: { kind: "key" },
  Numpad2: { kind: "key" },
  Numpad3: { kind: "key" },
  Numpad4: { kind: "key" },
  Numpad5: { kind: "key" },
  Numpad6: { kind: "key" },
  Numpad7: { kind: "key" },
  Numpad8: { kind: "key" },
  Numpad9: { kind: "key" },
  NumpadAdd: { kind: "key" },
  NumpadSubtract: { kind: "key" },
  NumpadMultiply: { kind: "key" },
  NumpadDivide: { kind: "key" },
  NumpadDecimal: { kind: "key" },
  NumpadEnter: { kind: "key" },
  WASD: { kind: "cluster", keys: "WASD" },
  Arrows: { kind: "cluster", keys: "Arrows" },
  "Mouse.Left": { kind: "mouse", part: "left" },
  "Mouse.Right": { kind: "mouse", part: "right" },
  "Mouse.Middle": { kind: "mouse", part: "middle" },
  "Mouse.Wheel": { kind: "mouse", part: "wheel" },
  "Mouse.Delta": { kind: "mouse", part: "motion" },
  "Gamepad.South": { kind: "face", position: "south" },
  "Gamepad.East": { kind: "face", position: "east" },
  "Gamepad.West": { kind: "face", position: "west" },
  "Gamepad.North": { kind: "face", position: "north" },
  "Gamepad.L1": { kind: "bumper", side: "left" },
  "Gamepad.R1": { kind: "bumper", side: "right" },
  "Gamepad.L2": { kind: "trigger", side: "left" },
  "Gamepad.R2": { kind: "trigger", side: "right" },
  "Gamepad.Select": { kind: "center", side: "left" },
  "Gamepad.Start": { kind: "center", side: "right" },
  "Gamepad.LeftStickPress": { kind: "stick", side: "left", detail: "press" },
  "Gamepad.RightStickPress": { kind: "stick", side: "right", detail: "press" },
  "Gamepad.LeftStick": { kind: "stick", side: "left", detail: "any" },
  "Gamepad.RightStick": { kind: "stick", side: "right", detail: "any" },
  "Gamepad.DPad": { kind: "dpad", arm: "any" },
  "Gamepad.DPadUp": { kind: "dpad", arm: "up" },
  "Gamepad.DPadDown": { kind: "dpad", arm: "down" },
  "Gamepad.DPadLeft": { kind: "dpad", arm: "left" },
  "Gamepad.DPadRight": { kind: "dpad", arm: "right" },
  "Gamepad.LeftStickUp": { kind: "stick", side: "left", detail: "up" },
  "Gamepad.LeftStickDown": { kind: "stick", side: "left", detail: "down" },
  "Gamepad.LeftStickLeft": { kind: "stick", side: "left", detail: "left" },
  "Gamepad.LeftStickRight": { kind: "stick", side: "left", detail: "right" },
  "Touch.Stick": { kind: "touch", part: "stick" },
  "Touch.Drag": { kind: "touch", part: "drag" },
  "Touch.Pinch": { kind: "touch", part: "pinch" },
  "Touch.ButtonA": { kind: "touch", part: "buttonA" },
  "Touch.ButtonB": { kind: "touch", part: "buttonB" },
  "Touch.ButtonC": { kind: "touch", part: "buttonC" },
  "Touch.ButtonD": { kind: "touch", part: "buttonD" },
  "Touch.ButtonE": { kind: "touch", part: "buttonE" },
  "Touch.ButtonF": { kind: "touch", part: "buttonF" },
  "Touch.Menu": { kind: "touch", part: "menu" },
  "Touch.SwipeUp": { kind: "touch", part: "swipeUp" },
  "Touch.SwipeDown": { kind: "touch", part: "swipeDown" },
  "Touch.SwipeLeft": { kind: "touch", part: "swipeLeft" },
  "Touch.SwipeRight": { kind: "touch", part: "swipeRight" },
  "Touch.Tap": { kind: "touch", part: "tap" },
};

/** Every non-composite control id, in the order of {@link CONTROL_SHAPES}. */
export const CONTROL_IDS: readonly ControlId[] = Object.keys(CONTROL_SHAPES) as ControlId[];

/** True for a key whose label is a character the keyboard layout may change (`KeyQ`, `Digit1`, `Minus`). */
export function isCharacterKey(id: string): boolean {
  const shape = (CONTROL_SHAPES as Readonly<Record<string, ControlShape>>)[id];
  return shape !== undefined && shape.kind === "key" && shape.char !== undefined;
}

/** True for a keyboard key (character, named or arrow key; not the WASD/Arrows clusters). */
export function isKeyControl(id: string): boolean {
  const shape = (CONTROL_SHAPES as Readonly<Record<string, ControlShape>>)[id];
  return shape !== undefined && (shape.kind === "key" || shape.kind === "arrowKey");
}

/** The shape of a control id, or undefined for an unknown id. */
export function controlShape(id: string): ControlShape | undefined {
  return (CONTROL_SHAPES as Readonly<Record<string, ControlShape>>)[id];
}
