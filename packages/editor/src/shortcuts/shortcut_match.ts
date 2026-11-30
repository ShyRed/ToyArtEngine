/**
 * Keyboard binding strings with modifier prefixes (M08 §16.1): `"Control+Shift+KeyZ"`. Stream A1
 * adds `matchesShortcut` and `shortcutLabel` to `@toyart/input`; until it lands this module holds
 * the same functions with the contract's signatures, and the editor imports them from here only.
 *
 * @module
 */

/** The DOM key event fields a match reads. */
export interface KeyEventLike {
  readonly code: string;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly metaKey: boolean;
}

/** Modifier prefixes in their required order. */
const MODIFIERS = ["Control", "Alt", "Shift", "Meta"] as const;

/** Splits a binding into its modifiers and key; null when the prefixes are out of order. */
export function parseShortcut(
  binding: string,
): { readonly modifiers: ReadonlySet<string>; readonly key: string } | null {
  const parts = binding.split("+");
  const key = parts.pop() ?? "";
  if (key === "") return null;
  let last = -1;
  for (const part of parts) {
    const at = MODIFIERS.indexOf(part as typeof MODIFIERS[number]);
    if (at <= last) return null;
    last = at;
  }
  return { modifiers: new Set(parts), key };
}

/** True when the DOM key event matches a keyboard binding string (with or without modifiers). */
export function matchesShortcut(event: KeyEventLike, binding: string): boolean {
  const parsed = parseShortcut(binding);
  if (parsed === null || parsed.key !== event.code) return false;
  return parsed.modifiers.has("Control") === event.ctrlKey &&
    parsed.modifiers.has("Alt") === event.altKey &&
    parsed.modifiers.has("Shift") === event.shiftKey &&
    parsed.modifiers.has("Meta") === event.metaKey;
}

/** "Control+Shift+KeyZ" → "Ctrl+Shift+Z" (platform-neutral label for menus). */
export function shortcutLabel(binding: string): string {
  const parsed = parseShortcut(binding);
  if (parsed === null) return binding;
  const names: string[] = [];
  for (const modifier of MODIFIERS) {
    if (parsed.modifiers.has(modifier)) names.push(modifier === "Control" ? "Ctrl" : modifier);
  }
  names.push(keyLabel(parsed.key));
  return names.join("+");
}

/** "KeyZ" → "Z", "Digit1" → "1", "Numpad7" → "Num 7", others unchanged. */
function keyLabel(code: string): string {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad\d$/.test(code)) return `Num ${code.slice(6)}`;
  return code;
}
