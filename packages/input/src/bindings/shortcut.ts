/**
 * Keyboard bindings with modifier prefixes (EDT-18, M08 contract §16.1): `"Control+KeyZ"`,
 * `"Control+Shift+KeyZ"`, ...
 *
 * - Prefixes come in the fixed order `Control+`, `Alt+`, `Shift+`, `Meta+`; any other order, a
 *   repeated prefix or a non-key control after them is not a Binding (TAE3002).
 * - A prefixed binding is pressed when its key goes down with **exactly** those modifiers held (left
 *   or right). The keyboard adapter reports it as its own button control, whose id is the binding
 *   string ({@link shortcutIdOf}); unprefixed key bindings keep their M05 behaviour (they fire
 *   whatever modifiers are held).
 * - {@link matchesShortcut} is the editor's matcher for DOM key events (Ticks are held in Edit
 *   Mode, so the editor cannot read Actions): it is exact for prefixed and unprefixed bindings
 *   alike, so `"KeyS"` does not match Ctrl+S. A modifier key's own flag is ignored (`"ShiftLeft"`
 *   matches the ShiftLeft keydown, whose `shiftKey` is true).
 *
 * Pure; allocation-free except {@link shortcutLabel}.
 *
 * @module
 */

import { isKeyCode, type KeyCode } from "../key_codes.ts";

/** The modifier names of a prefix, in their required order. */
export const SHORTCUT_MODIFIERS: readonly ["Control", "Alt", "Shift", "Meta"] = [
  "Control",
  "Alt",
  "Shift",
  "Meta",
];

/** One modifier of a prefix. */
export type ShortcutModifier = (typeof SHORTCUT_MODIFIERS)[number];

/** A non-empty modifier prefix in the required order (`"Control+"`, `"Control+Shift+"`, ...). */
export type ShortcutPrefix = Exclude<
  `${"Control+" | ""}${"Alt+" | ""}${"Shift+" | ""}${"Meta+" | ""}`,
  ""
>;

/** A key Binding with modifiers: `"Control+KeyZ"` (M08 §16.1). */
export type ModifiedKeyBinding = `${ShortcutPrefix}${KeyCode}`;

/** The part of a DOM `KeyboardEvent` shortcuts read. */
export interface KeyEventLike {
  readonly code: string;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly metaKey: boolean;
}

/** Bit of each modifier in a mask (the order of {@link SHORTCUT_MODIFIERS}). */
const CONTROL = 1;
const ALT = 2;
const SHIFT = 4;
const META = 8;
const MODIFIER_BITS: Readonly<Record<ShortcutModifier, number>> = {
  Control: CONTROL,
  Alt: ALT,
  Shift: SHIFT,
  Meta: META,
};
/** The prefix of every modifier mask (index = mask). */
const PREFIXES: readonly string[] = Array.from({ length: 16 }, (_, mask) => {
  let prefix = "";
  for (const name of SHORTCUT_MODIFIERS) {
    if ((mask & MODIFIER_BITS[name]) !== 0) prefix += `${name}+`;
  }
  return prefix;
});
/** The modifier a modifier key itself sets (its own flag is ignored when matching). */
const MODIFIER_KEYS: Readonly<Record<string, number>> = {
  ControlLeft: CONTROL,
  ControlRight: CONTROL,
  AltLeft: ALT,
  AltRight: ALT,
  ShiftLeft: SHIFT,
  ShiftRight: SHIFT,
  MetaLeft: META,
  MetaRight: META,
};

/** The modifier bit a modifier key sets (`"ShiftLeft"` -> Shift); 0 for every other code. */
export function modifierKeyBit(code: string): number {
  return Object.hasOwn(MODIFIER_KEYS, code) ? MODIFIER_KEYS[code] : 0;
}

/** The bit of a modifier name; undefined for anything else (own keys only). */
function modifierBit(name: string): number | undefined {
  return Object.hasOwn(MODIFIER_BITS, name) ? MODIFIER_BITS[name as ShortcutModifier] : undefined;
}

/** A binding string split into its modifier mask and key; null when it is not a key binding. */
export interface ParsedShortcut {
  /** Bits: Control 1, Alt 2, Shift 4, Meta 8 (0 for an unprefixed key). */
  readonly modifiers: number;
  readonly code: KeyCode;
}

/**
 * Splits `binding` into modifiers and key; null for anything that is not a key binding with a
 * well-formed prefix (wrong order, repeated modifier, unknown key, a non-key control).
 */
export function parseShortcut(binding: string): ParsedShortcut | null {
  if (typeof binding !== "string") return null;
  let modifiers = 0;
  let rest = binding;
  let lastBit = 0;
  for (;;) {
    const plus = rest.indexOf("+");
    if (plus < 0) break;
    const bit = modifierBit(rest.slice(0, plus));
    if (bit === undefined || bit <= lastBit) return null;
    modifiers |= bit;
    lastBit = bit;
    rest = rest.slice(plus + 1);
  }
  return isKeyCode(rest) ? { modifiers, code: rest } : null;
}

/** True for a key Binding with at least one modifier prefix in the required order. */
export function isModifiedKeyBinding(value: unknown): value is ModifiedKeyBinding {
  if (typeof value !== "string" || !value.includes("+")) return false;
  const parsed = parseShortcut(value);
  return parsed !== null && parsed.modifiers !== 0;
}

/**
 * The canonical spelling of a prefixed key binding written with its modifiers in another order or
 * repeated (`"Shift+Control+KeyZ"` → `["Control+Shift+KeyZ"]`), for TAE3002/TAE3012 hints; null
 * when `value` is not such a binding.
 */
export function shortcutHint(value: string): string[] | null {
  if (typeof value !== "string" || !value.includes("+")) return null;
  const parts = value.split("+");
  const code = parts.pop()!;
  if (!isKeyCode(code)) return null;
  let modifiers = 0;
  for (const part of parts) {
    const bit = modifierBit(part);
    if (bit === undefined) return null;
    modifiers |= bit;
  }
  return [formatShortcut(modifiers, code)];
}

/** The modifier mask of a key event, without the flag of the key itself when it is a modifier. */
export function eventModifiers(event: KeyEventLike): number {
  const mask = (event.ctrlKey ? CONTROL : 0) | (event.altKey ? ALT : 0) |
    (event.shiftKey ? SHIFT : 0) | (event.metaKey ? META : 0);
  return mask & ~modifierKeyBit(event.code);
}

/**
 * The control id the keyboard adapter reports for a key event: `"Control+KeyZ"` with modifiers
 * held, the code itself without. Allocation-free (the prefixes are precomputed; the concatenation
 * allocates only when a modifier is held).
 */
export function shortcutIdOf(event: KeyEventLike): string {
  const mask = eventModifiers(event);
  return mask === 0 ? event.code : PREFIXES[mask] + event.code;
}

/** The canonical binding string of a key with a modifier mask (`"Control+Shift+KeyZ"`). */
export function formatShortcut(modifiers: number, code: KeyCode): string {
  return PREFIXES[modifiers & 15] + code;
}

/**
 * True when the DOM key event matches a keyboard binding string (with or without modifiers): the
 * same key and exactly the binding's modifiers held. Non-key bindings never match.
 */
export function matchesShortcut(event: KeyEventLike, binding: string): boolean {
  const parsed = parseShortcut(binding);
  if (parsed === null || parsed.code !== event.code) return false;
  return parsed.modifiers === eventModifiers(event);
}

/** Short key names for labels (others show their code). */
const KEY_LABELS: Readonly<Record<string, string>> = {
  Escape: "Esc",
  Delete: "Del",
  Backspace: "Backspace",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Semicolon: ";",
  Quote: "'",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  PageUp: "PgUp",
  PageDown: "PgDn",
};
/** Modifier names in labels. */
const MODIFIER_LABELS: Readonly<Record<ShortcutModifier, string>> = {
  Control: "Ctrl",
  Alt: "Alt",
  Shift: "Shift",
  Meta: "Meta",
};

/** The label of one key code: `"KeyZ"` → `"Z"`, `"Digit1"` → `"1"`, `"Numpad7"` → `"Num 7"`. */
function keyLabel(code: string): string {
  if (code.startsWith("Key") && code.length === 4) return code.slice(3);
  if (code.startsWith("Digit") && code.length === 6) return code.slice(5);
  if (code.startsWith("Numpad")) return `Num ${code.slice(6)}`;
  return KEY_LABELS[code] ?? code;
}

/**
 * `"Control+Shift+KeyZ"` → `"Ctrl+Shift+Z"`: a platform-neutral label for menus and the palette.
 * A string that is not a key binding is returned unchanged.
 */
export function shortcutLabel(binding: string): string {
  const parsed = parseShortcut(binding);
  if (parsed === null) return binding;
  let label = "";
  for (const name of SHORTCUT_MODIFIERS) {
    if ((parsed.modifiers & MODIFIER_BITS[name]) !== 0) label += `${MODIFIER_LABELS[name]}+`;
  }
  return label + keyLabel(parsed.code);
}
