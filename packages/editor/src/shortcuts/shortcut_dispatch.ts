/**
 * Shortcut dispatch (M08 §16.2): finds the command whose current binding matches a DOM key
 * event. Ticks are held in Edit Mode, so the editor matches DOM events itself instead of reading
 * Actions in a Tick. Keys typed into editor text fields are not shortcuts, except Escape and
 * Control+S.
 *
 * @module
 */

import { type KeyEventLike, matchesShortcut } from "./shortcut_match.ts";

/** A command with the bindings that run it. */
export interface ShortcutBinding {
  readonly command: string;
  readonly bindings: readonly string[];
}

/** Bindings that still work while a text field has focus. */
const TEXT_FIELD_SHORTCUTS: readonly string[] = ["Escape", "Control+KeyS"];

/**
 * The command `event` runs, or null. `inTextField`: focus is in an editor text input (the
 * palette's own field handles its keys itself).
 */
export function findShortcut(
  event: KeyEventLike,
  bindings: readonly ShortcutBinding[],
  inTextField: boolean,
): string | null {
  for (const entry of bindings) {
    for (const binding of entry.bindings) {
      if (!matchesShortcut(event, binding)) continue;
      if (inTextField && !TEXT_FIELD_SHORTCUTS.includes(binding)) continue;
      return entry.command;
    }
  }
  return null;
}

/** True when the element is a text field (input other than buttons/checkboxes, textarea, editable). */
export function isTextField(element: unknown): boolean {
  if (typeof element !== "object" || element === null) return false;
  const node = element as { tagName?: string; type?: string; isContentEditable?: boolean };
  if (node.isContentEditable === true) return true;
  const tag = (node.tagName ?? "").toLowerCase();
  if (tag === "textarea") return true;
  if (tag !== "input") return false;
  return !["button", "checkbox", "radio", "range", "color", "submit", "reset"].includes(
    (node.type ?? "text").toLowerCase(),
  );
}
