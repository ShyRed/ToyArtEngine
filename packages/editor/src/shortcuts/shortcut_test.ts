/**
 * Shortcuts (M08 §16.1, §16.2): modifier prefixes match exactly, labels are platform-neutral,
 * dispatch prefers the editor Actions' current bindings, and text fields only pass Escape and
 * Control+S.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { actionBindings, EDITOR_ACTIONS } from "./editor_actions.ts";
import { findShortcut, isTextField } from "./shortcut_dispatch.ts";
import {
  type KeyEventLike,
  matchesShortcut,
  parseShortcut,
  shortcutLabel,
} from "./shortcut_match.ts";

const key = (code: string, mods: Partial<KeyEventLike> = {}): KeyEventLike => ({
  code,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...mods,
});

Deno.test("matchesShortcut needs exactly the listed modifiers", () => {
  assertEquals(matchesShortcut(key("KeyZ", { ctrlKey: true }), "Control+KeyZ"), true);
  assertEquals(
    matchesShortcut(key("KeyZ", { ctrlKey: true, shiftKey: true }), "Control+KeyZ"),
    false,
  );
  assertEquals(
    matchesShortcut(key("KeyZ", { ctrlKey: true, shiftKey: true }), "Control+Shift+KeyZ"),
    true,
  );
  assertEquals(matchesShortcut(key("KeyW"), "KeyW"), true);
  assertEquals(matchesShortcut(key("KeyW", { ctrlKey: true }), "KeyW"), false);
  assertEquals(parseShortcut("Shift+Control+KeyZ"), null, "prefixes must be in order");
});

Deno.test("shortcutLabel is platform-neutral", () => {
  assertEquals(shortcutLabel("Control+Shift+KeyZ"), "Ctrl+Shift+Z");
  assertEquals(shortcutLabel("Numpad7"), "Num 7");
  assertEquals(shortcutLabel("F2"), "F2");
  assertEquals(shortcutLabel("Digit1"), "1");
});

Deno.test("dispatch uses current bindings, falls back to defaults, and guards text fields", () => {
  const bindings = {
    of: (target: string) => {
      if (target === "editorUndo") return ["Control+KeyU"];
      throw new Error("unknown Action");
    },
  };
  const table = EDITOR_ACTIONS.map((definition) => ({
    command: definition.command,
    bindings: actionBindings(bindings, definition),
  }));
  assertEquals(findShortcut(key("KeyU", { ctrlKey: true }), table, false), "editor.undo");
  assertEquals(findShortcut(key("KeyZ", { ctrlKey: true }), table, false), null);
  assertEquals(findShortcut(key("KeyY", { ctrlKey: true }), table, false), "editor.redo");
  assertEquals(findShortcut(key("KeyW"), table, false), "editor.toolMove");
  assertEquals(findShortcut(key("KeyW"), table, true), null);
  assertEquals(findShortcut(key("KeyS", { ctrlKey: true }), table, true), "editor.save");
  assertEquals(findShortcut(key("Escape"), table, true), "editor.deselect");
});

Deno.test("isTextField recognises text inputs only", () => {
  assertEquals(isTextField({ tagName: "INPUT", type: "text" }), true);
  assertEquals(isTextField({ tagName: "INPUT", type: "checkbox" }), false);
  assertEquals(isTextField({ tagName: "TEXTAREA" }), true);
  assertEquals(isTextField({ tagName: "DIV", isContentEditable: true }), true);
  assertEquals(isTextField({ tagName: "CANVAS" }), false);
  assertEquals(isTextField(null), false);
});
