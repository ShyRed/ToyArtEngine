import { assert, assertEquals } from "@std/assert";
import { createTestInput, FakeEventTarget } from "../testing/fakes.ts";
import { isTextEntryTarget } from "./device_targets.ts";
import { attachKeyboard, isEditableTarget } from "./keyboard.ts";

Deno.test("keyboard: keydown/keyup by KeyboardEvent.code drive Actions and composites", () => {
  const t = createTestInput();
  const window = new FakeEventTarget();
  attachKeyboard(t.input, window);
  const down = window.dispatch("keydown", { code: "Space" });
  assert(down.defaultPrevented, "bound keys do not scroll the page");
  window.dispatch("keydown", { code: "KeyD" });
  t.frame(1, () => {
    assert(t.input.pressed("jump"));
    assertEquals(t.input.axis("move"), { x: 1, y: 0 });
  });
  assertEquals(t.input.device, "keyboardMouse");
  window.dispatch("keyup", { code: "Space" });
  t.frame(1, () => assert(t.input.released("jump")));
});

Deno.test("keyboard: auto-repeat keydown is not a new press", () => {
  const t = createTestInput();
  const window = new FakeEventTarget();
  attachKeyboard(t.input, window);
  window.dispatch("keydown", { code: "Space" });
  t.frame(1);
  const repeat = window.dispatch("keydown", { code: "Space", repeat: true });
  assert(repeat.defaultPrevented);
  t.frame(1, () => assertEquals(t.input.pressed("jump"), false));
});

Deno.test("keyboard: unbound keys are ignored and keep their default action", () => {
  const t = createTestInput();
  const window = new FakeEventTarget();
  attachKeyboard(t.input, window);
  const event = window.dispatch("keydown", { code: "KeyZ" });
  assertEquals(event.defaultPrevented, false);
  assertEquals(window.dispatch("keydown", { code: "F5" }).defaultPrevented, false);
});

Deno.test("keyboard: keys typed into text fields belong to the field", () => {
  const t = createTestInput();
  const window = new FakeEventTarget();
  attachKeyboard(t.input, window);
  const event = window.dispatch("keydown", { code: "Space", target: { tagName: "input" } });
  assertEquals(event.defaultPrevented, false);
  t.frame(1, () => assertEquals(t.input.pressed("jump"), false));
  assert(isEditableTarget({ tagName: "TEXTAREA" }));
  assert(isEditableTarget({ tagName: "DIV", isContentEditable: true }));
  assertEquals(isEditableTarget({ tagName: "CANVAS" }), false);
  assertEquals(isEditableTarget(null), false);
});

Deno.test("keyboard: blur releases everything that is held", () => {
  const t = createTestInput();
  const window = new FakeEventTarget();
  attachKeyboard(t.input, window);
  window.dispatch("keydown", { code: "Space" });
  window.dispatch("keydown", { code: "KeyW" });
  t.input.setButton("Mouse.Left", true);
  t.frame(1);
  window.dispatch("blur");
  t.frame(1, () => {
    assert(t.input.released("jump"));
    assertEquals(t.input.axis("move"), { x: 0, y: 0 });
  });
  assertEquals(t.input.isButtonDown("Mouse.Left"), false);
});

Deno.test("keyboard: detach removes every listener", () => {
  const t = createTestInput();
  const window = new FakeEventTarget();
  const detach = attachKeyboard(t.input, window);
  assertEquals(window.listenerCount(), 6);
  detach();
  assertEquals(window.listenerCount(), 0);
  window.dispatch("keydown", { code: "Space" });
  t.frame(1, () => assertEquals(t.input.held("jump"), false));
});

// ---------------------------------------------------------------- M05 §8.7 (INP-13)

/** A fake layer element that contains the given nodes. */
function layer(...nodes: object[]): Element {
  const contained = new Set<unknown>(nodes);
  return { contains: (node: unknown) => contained.has(node) } as unknown as Element;
}

function input(type: string): { tagName: string; type: string } {
  return { tagName: "INPUT", type };
}

const TEXT_ENTRY_TYPES = [
  "",
  "text",
  "search",
  "email",
  "url",
  "tel",
  "password",
  "number",
  "date",
  "time",
  "datetime-local",
  "month",
  "week",
];
const NOT_TEXT_ENTRY_TYPES = [
  "range",
  "checkbox",
  "radio",
  "color",
  "file",
  "button",
  "submit",
  "reset",
  "image",
];

Deno.test("isTextEntryTarget: text-entry inputs, textarea, select and contentEditable; not range or buttons", () => {
  for (const type of TEXT_ENTRY_TYPES) assert(isTextEntryTarget(input(type)), type || "(no type)");
  for (const type of NOT_TEXT_ENTRY_TYPES) {
    assertEquals(isTextEntryTarget(input(type)), false, type);
  }
  assert(isTextEntryTarget({ tagName: "TEXTAREA" }));
  assert(isTextEntryTarget({ tagName: "select" }));
  assert(isTextEntryTarget({ tagName: "DIV", isContentEditable: true }));
  assertEquals(isTextEntryTarget({ tagName: "BUTTON" }), false);
  assertEquals(isTextEntryTarget(null), false);
});

Deno.test("keyboard ownership: inside the menu layer only text entry owns its keys (every type, both ways)", () => {
  for (const type of [...TEXT_ENTRY_TYPES, ...NOT_TEXT_ENTRY_TYPES]) {
    const t = createTestInput();
    const window = new FakeEventTarget();
    const target = input(type);
    attachKeyboard(t.input, window, {
      scope: { menuLayer: () => layer(target), devLayer: () => null },
    });
    t.input.contexts.push("menu");
    const event = window.dispatch("keydown", { code: "ArrowRight", target });
    const textEntry = TEXT_ENTRY_TYPES.includes(type);
    t.frame(1);
    assertEquals(t.input.pressed("menuRight"), !textEntry, `type "${type}"`);
    assertEquals(event.defaultPrevented, !textEntry, `type "${type}" preventDefault`);
  }
});

Deno.test("keyboard ownership: a range input in the dev layer gets no Action and no preventDefault; in a Screen it does", () => {
  const range = input("range");
  const scoped = (where: "dev" | "menu") => {
    const t = createTestInput();
    const window = new FakeEventTarget();
    attachKeyboard(t.input, window, {
      scope: {
        menuLayer: () => (where === "menu" ? layer(range) : layer()),
        devLayer: () => (where === "dev" ? layer(range) : layer()),
      },
    });
    t.input.contexts.push("menu");
    const event = window.dispatch("keydown", { code: "ArrowLeft", target: range });
    t.frame(1);
    return { pressed: t.input.pressed("menuLeft"), prevented: event.defaultPrevented };
  };
  assertEquals(scoped("dev"), { pressed: false, prevented: false });
  assertEquals(scoped("menu"), { pressed: true, prevented: true });
});

Deno.test("keyboard ownership: outside the layers every form control keeps its keys (M01); body is the Game's", () => {
  const t = createTestInput();
  const window = new FakeEventTarget();
  attachKeyboard(t.input, window, { scope: { menuLayer: () => layer(), devLayer: () => layer() } });
  window.dispatch("keydown", { code: "Space", target: input("checkbox") });
  t.frame(1, () => assertEquals(t.input.pressed("jump"), false));
  window.dispatch("keyup", { code: "Space", target: input("checkbox") });
  window.dispatch("keydown", { code: "Space", target: { tagName: "BODY" } });
  t.frame(1, () => assert(t.input.pressed("jump")));
});

Deno.test("keyboard ownership: a reserved dev key belongs to the engine wherever focus is", () => {
  const t = createTestInput({ actions: { interact: ["F3"] } });
  const window = new FakeEventTarget();
  attachKeyboard(t.input, window);
  t.input.bindings.reserve("F3", "debugOverlay");
  const event = window.dispatch("keydown", { code: "F3" });
  assertEquals(event.defaultPrevented, false);
  t.frame(1, () => assertEquals(t.input.pressed("interact"), false));
});

Deno.test("keyboard: focus moving to text entry in a Screen calls releaseAll (no stuck Action)", () => {
  const t = createTestInput();
  const window = new FakeEventTarget();
  const field = input("text");
  attachKeyboard(t.input, window, {
    scope: { menuLayer: () => layer(field), devLayer: () => null },
  });
  window.dispatch("keydown", { code: "KeyD" });
  window.dispatch("keydown", { code: "Space" });
  t.frame(1);
  window.dispatch("focusin", { target: { tagName: "BUTTON" } });
  t.frame(1, () => assert(t.input.held("jump"), "a button is owned by the Game: nothing released"));
  window.dispatch("focusin", { target: field });
  t.frame(1, () => {
    assert(t.input.released("jump"));
    assertEquals(t.input.axis("move"), { x: 0, y: 0 });
  });
});

Deno.test("keyboard: hold W, blur, no keyup, focus, press W moves on that first press; Alt is up after Alt+Tab", () => {
  const t = createTestInput({ actions: { interact: ["AltLeft"] } });
  const window = new FakeEventTarget();
  attachKeyboard(t.input, window);
  window.dispatch("keydown", { code: "KeyW" });
  window.dispatch("keydown", { code: "AltLeft" });
  t.frame(1, () => assertEquals(t.input.axis("move"), { x: 0, y: 1 }));
  window.dispatch("blur"); // Alt+Tab: the keyups never arrive
  t.frame(1, () => {
    assertEquals(t.input.axis("move"), { x: 0, y: 0 });
    assert(t.input.released("interact"));
  });
  assertEquals(t.input.isButtonDown("AltLeft"), false);
  window.dispatch("keydown", { code: "KeyW" });
  t.frame(1, () => assertEquals(t.input.axis("move"), { x: 0, y: 1 }, "the first press counts"));
});

Deno.test("keyboard: blur and a hidden page suppress held gamepad buttons until they go up", () => {
  const t = createTestInput();
  const window = new FakeEventTarget();
  attachKeyboard(t.input, window);
  t.input.setButton("Gamepad.South", true);
  t.frame(1);
  window.dispatch("visibilitychange", { target: { visibilityState: "visible" } });
  t.frame(1, () => assert(t.input.held("jump"), "visible: nothing happens"));
  window.dispatch("visibilitychange", { target: { visibilityState: "hidden" } });
  t.frame(1, () => assert(t.input.released("jump")));
  t.input.setButton("Gamepad.South", true); // re-polled, still down
  t.frame(1, () => assertEquals(t.input.held("jump"), false));
  t.input.setButton("Gamepad.South", false);
  t.input.setButton("Gamepad.South", true);
  t.frame(1, () => assert(t.input.pressed("jump")));
});

Deno.test("keyboard: blur cancels a pending capture", async () => {
  const t = createTestInput();
  const window = new FakeEventTarget();
  attachKeyboard(t.input, window);
  let result: unknown = "pending";
  t.input.captureNext().then((value) => (result = value));
  window.dispatch("blur");
  await Promise.resolve();
  assertEquals(result, null);
  assertEquals(t.input.contexts.stack, ["gameplay"]);
});
