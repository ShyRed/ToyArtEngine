import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, type ToyArtError } from "@toyart/core";
import { bindingDimension, formatBinding, parseBinding, parseBindingString } from "../bindings.ts";
import { DEFAULT_BINDING_CONTEXTS, EDITOR_DEFAULT_BINDINGS } from "../default_bindings.ts";
import { attachKeyboard } from "../devices/keyboard.ts";
import { resolveInputOptions } from "../resolve_input_options.ts";
import { createTestInput, FakeEventTarget } from "../testing/fakes.ts";
import {
  isModifiedKeyBinding,
  type KeyEventLike,
  matchesShortcut,
  parseShortcut,
  shortcutLabel,
} from "./shortcut.ts";

function thrown(fn: () => unknown): ToyArtError {
  const error = assertThrows(fn);
  assert(isToyArtError(error), String(error));
  return error;
}

function key(code: string, modifiers: Partial<KeyEventLike> = {}): KeyEventLike {
  return { code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...modifiers };
}

Deno.test("modifier prefixes parse in the order Control, Alt, Shift, Meta", () => {
  assertEquals(parseShortcut("KeyZ"), { modifiers: 0, code: "KeyZ" });
  assertEquals(parseShortcut("Control+KeyZ"), { modifiers: 1, code: "KeyZ" });
  assertEquals(parseShortcut("Control+Alt+Shift+Meta+F2"), { modifiers: 15, code: "F2" });
  for (const bad of ["Shift+Control+KeyZ", "Control+Control+KeyZ", "Control+", "Hyper+KeyZ"]) {
    assertEquals(parseShortcut(bad), null, bad);
  }
  assertEquals(parseShortcut("Control+Gamepad.South"), null, "only keys take modifiers");
  assertEquals(parseShortcut("constructor+KeyZ"), null);
  assert(isModifiedKeyBinding("Control+Shift+KeyZ"));
  assertEquals(isModifiedKeyBinding("KeyZ"), false);
});

Deno.test("prefixed key bindings are button Bindings; a wrong order is TAE3002 with a hint", () => {
  assertEquals(parseBinding("Control+Shift+KeyZ"), "Control+Shift+KeyZ");
  assertEquals(bindingDimension("Control+KeyS"), "button");
  assertEquals(parseBindingString("Alt+Digit1"), "Alt+Digit1");
  assertEquals(formatBinding("Control+KeyY"), "Control+KeyY");
  const error = thrown(() => parseBinding("Shift+Control+KeyZ"));
  assertEquals(error.code, "TAE3002");
  assert(error.message.includes("Control+Shift+KeyZ"), error.message);
  assertEquals(thrown(() => parseBindingString("Shift+Control+KeyZ")).code, "TAE3012");
  assertEquals(
    resolveInputOptions({ actions: { jump: ["Control+Space"] } }).actions[0].bindings,
    ["Control+Space"],
  );
});

Deno.test("matchesShortcut needs exactly the binding's modifiers (left or right)", () => {
  assert(matchesShortcut(key("KeyZ", { ctrlKey: true }), "Control+KeyZ"));
  assertEquals(
    matchesShortcut(key("KeyZ", { ctrlKey: true, shiftKey: true }), "Control+KeyZ"),
    false,
  );
  assert(matchesShortcut(key("KeyZ", { ctrlKey: true, shiftKey: true }), "Control+Shift+KeyZ"));
  assertEquals(matchesShortcut(key("KeyS", { ctrlKey: true }), "KeyS"), false, "exact");
  assert(matchesShortcut(key("KeyS"), "KeyS"));
  assertEquals(matchesShortcut(key("KeyY", { ctrlKey: true }), "Control+KeyZ"), false);
  assert(matchesShortcut(key("ShiftLeft", { shiftKey: true }), "ShiftLeft"), "own flag ignored");
  assertEquals(matchesShortcut(key("KeyZ", { ctrlKey: true }), "WASD"), false);
});

Deno.test("shortcutLabel shows platform-neutral labels", () => {
  assertEquals(shortcutLabel("Control+Shift+KeyZ"), "Ctrl+Shift+Z");
  assertEquals(shortcutLabel("Control+KeyK"), "Ctrl+K");
  assertEquals(shortcutLabel("Alt+Meta+Digit1"), "Alt+Meta+1");
  assertEquals(shortcutLabel("Delete"), "Del");
  assertEquals(shortcutLabel("Escape"), "Esc");
  assertEquals(shortcutLabel("Numpad7"), "Num 7");
  assertEquals(shortcutLabel("F2"), "F2");
  assertEquals(shortcutLabel("Gamepad.South"), "Gamepad.South");
});

Deno.test("the editor Actions and their §16.2 defaults live in the editor context", () => {
  const resolved = resolveInputOptions({});
  const editor = resolved.contexts.find((context) => context.name === "editor");
  assertEquals(editor?.actions, Object.keys(EDITOR_DEFAULT_BINDINGS));
  assertEquals(editor?.below, "block");
  assertEquals(DEFAULT_BINDING_CONTEXTS.editor.actions?.length, 21);
  const bindings = new Map(resolved.actions.map((action) => [action.name, action.bindings]));
  assertEquals(bindings.get("editorRedo"), ["Control+Shift+KeyZ", "Control+KeyY"]);
  assertEquals(bindings.get("editorToolMove"), ["KeyW"]);
  assertEquals(bindings.get("editorDeselect"), ["Escape"]);
  const gameplay = resolved.contexts.find((context) => context.name === "gameplay");
  assertEquals(gameplay?.actions.some((name) => name.startsWith("editor")), false);
});

Deno.test("M22 §7.2: Ctrl+1/2/3 switch Workspace Layouts through editor-context Actions", () => {
  const resolved = resolveInputOptions({});
  const editor = resolved.contexts.find((context) => context.name === "editor");
  const bindings = new Map(resolved.actions.map((action) => [action.name, action.bindings]));
  const workspaces = [
    ["editorWorkspaceLevel", "Control+Digit1"],
    ["editorWorkspaceTerrain", "Control+Digit2"],
    ["editorWorkspaceDebug", "Control+Digit3"],
  ] as const;
  for (const [action, chord] of workspaces) {
    assert(editor?.actions.includes(action), action);
    assertEquals(bindings.get(action), [chord]);
    assert(matchesShortcut(key(chord.slice("Control+".length), { ctrlKey: true }), chord));
  }
  assertEquals(shortcutLabel("Control+Digit2"), "Ctrl+2");
});

Deno.test("keyboard: a chord presses its Action only with exactly its modifiers", () => {
  const t = createTestInput();
  const window = new FakeEventTarget();
  attachKeyboard(t.input, window);
  t.input.contexts.push("editor");
  const ctrl = { ctrlKey: true, altKey: false, shiftKey: false, metaKey: false };
  window.dispatch("keydown", { code: "ControlLeft", ...ctrl });
  const down = window.dispatch("keydown", { code: "KeyZ", ...ctrl });
  assert(down.defaultPrevented, "a routed chord keeps the browser's own shortcut away");
  t.frame(1, () => {
    assert(t.input.pressed("editorUndo"));
    assertEquals(t.input.pressed("editorRedo"), false);
  });
  window.dispatch("keyup", { code: "KeyZ", ...ctrl });
  t.frame(1, () => assert(t.input.released("editorUndo")));
  window.dispatch("keydown", { code: "KeyZ", ...ctrl, shiftKey: true });
  t.frame(1, () => {
    assert(t.input.pressed("editorRedo"));
    assertEquals(t.input.pressed("editorUndo"), false, "exact modifiers");
  });
  window.dispatch("keyup", { code: "KeyZ", ...ctrl, shiftKey: true });
  window.dispatch("keydown", { code: "KeyW" });
  t.frame(1, () => assert(t.input.pressed("editorToolMove")));
});

Deno.test("keyboard: chords do not reach gameplay while the editor context is inactive", () => {
  const t = createTestInput();
  const window = new FakeEventTarget();
  attachKeyboard(t.input, window);
  const down = window.dispatch("keydown", {
    code: "KeyK",
    ctrlKey: true,
    altKey: false,
    shiftKey: false,
    metaKey: false,
  });
  assertEquals(down.defaultPrevented, false, "not routed: the page keeps Ctrl+K");
  t.frame(1, () => assertEquals(t.input.pressed("editorPalette"), false));
});
