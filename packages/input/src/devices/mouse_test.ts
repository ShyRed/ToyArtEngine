import { assert, assertEquals } from "@std/assert";
import { createTestInput, FakeCanvas } from "../testing/fakes.ts";
import { attachMouse, wheelNotches } from "./mouse.ts";

const MOUSE = { pointerType: "mouse", pointerId: 1 };

Deno.test("mouse: buttons follow PointerEvent.buttons, including chorded presses", () => {
  const t = createTestInput({ actions: { jump: ["Mouse.Left"], interact: ["Mouse.Right"] } });
  const canvas = new FakeCanvas();
  attachMouse(t.input, canvas, { pointerLock: "off" });
  canvas.dispatch("pointerdown", { ...MOUSE, buttons: 1 });
  t.frame(1, () => assert(t.input.pressed("jump")));
  assertEquals(t.input.device, "keyboardMouse");
  // A second button while the first is down only fires pointermove.
  canvas.dispatch("pointermove", { ...MOUSE, buttons: 3, movementX: 0, movementY: 0 });
  t.frame(1, () => assert(t.input.pressed("interact")));
  canvas.dispatch("pointerup", { ...MOUSE, buttons: 0 });
  t.frame(1, () => {
    assert(t.input.released("jump"));
    assert(t.input.released("interact"));
  });
  canvas.dispatch("pointerdown", { ...MOUSE, buttons: 4 });
  assert(t.input.isButtonDown("Mouse.Middle") === false, "Middle is not bound here");
});

Deno.test("mouse: Mouse.Delta is movement in pixels with y+ = up", () => {
  const t = createTestInput();
  const canvas = new FakeCanvas();
  attachMouse(t.input, canvas, { pointerLock: "off" });
  canvas.dispatch("pointermove", { ...MOUSE, buttons: 0, movementX: 4, movementY: 3 });
  canvas.dispatch("pointermove", { ...MOUSE, buttons: 0, movementX: 1, movementY: -1 });
  t.frame(1, () => assertEquals(t.input.axis("look"), { x: 5, y: -2 }));
  assertEquals(t.input.axis("look"), { x: 5, y: -2 });
  t.frame(1, () => assertEquals(t.input.axis("look"), { x: 0, y: 0 }));
});

Deno.test("mouse: Mouse.Wheel in notches, positive away from the Player; wheel never scrolls the page", () => {
  const t = createTestInput();
  const canvas = new FakeCanvas();
  attachMouse(t.input, canvas, { pointerLock: "off" });
  assertEquals(canvas.listenerOptions.get("wheel"), { passive: false });
  const event = canvas.dispatch("wheel", { deltaY: -100, deltaMode: 0 });
  assert(event.defaultPrevented);
  t.frame(1, () => assertEquals(t.input.axis("zoom"), 1));
  assertEquals(wheelNotches(3, 1), -1);
  assertEquals(wheelNotches(-1, 2), 1);
  assertEquals(wheelNotches(50, 0), -0.5);
});

Deno.test("mouse: contextmenu is suppressed so the right button can be bound", () => {
  const t = createTestInput();
  const canvas = new FakeCanvas();
  attachMouse(t.input, canvas, { pointerLock: "off" });
  assert(canvas.dispatch("contextmenu").defaultPrevented);
});

Deno.test("mouse: touch pointers are left to the touch adapter", () => {
  const t = createTestInput({ actions: { jump: ["Mouse.Left"] } });
  const canvas = new FakeCanvas();
  attachMouse(t.input, canvas, { pointerLock: "off" });
  canvas.dispatch("pointerdown", { pointerType: "touch", pointerId: 5, buttons: 1 });
  canvas.dispatch("pointermove", { pointerType: "touch", pointerId: 5, buttons: 1, movementX: 9 });
  t.frame(1, () => {
    assertEquals(t.input.held("jump"), false);
    assertEquals(t.input.axis("look"), { x: 0, y: 0 });
  });
});

Deno.test("mouse: pointerLock onClick requests pointer lock on a click; off never does", () => {
  const t = createTestInput();
  const locked = new FakeCanvas();
  attachMouse(t.input, locked, { pointerLock: "onClick" });
  locked.dispatch("pointerdown", { ...MOUSE, buttons: 1 });
  assertEquals(locked.pointerLockRequests, 1);
  const free = new FakeCanvas();
  attachMouse(t.input, free, { pointerLock: "off" });
  free.dispatch("pointerdown", { ...MOUSE, buttons: 1 });
  assertEquals(free.pointerLockRequests, 0);
});

Deno.test("mouse: detach removes every listener and releases the buttons", () => {
  const t = createTestInput({ actions: { jump: ["Mouse.Left"] } });
  const canvas = new FakeCanvas();
  const detach = attachMouse(t.input, canvas, { pointerLock: "off" });
  canvas.dispatch("pointerdown", { ...MOUSE, buttons: 1 });
  detach();
  assertEquals(canvas.listenerCount(), 0);
  assertEquals(t.input.isButtonDown("Mouse.Left"), false);
});
