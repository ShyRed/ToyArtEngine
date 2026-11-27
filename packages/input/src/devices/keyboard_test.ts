import { assert, assertEquals } from "@std/assert";
import { createTestInput, FakeEventTarget } from "../testing/fakes.ts";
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
  assertEquals(window.listenerCount(), 3);
  detach();
  assertEquals(window.listenerCount(), 0);
  window.dispatch("keydown", { code: "Space" });
  t.frame(1, () => assertEquals(t.input.held("jump"), false));
});
