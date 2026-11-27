import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { createTestInput, FakeCanvas } from "../testing/fakes.ts";
import { attachTouch, TOUCH_PINCH_STEP, TOUCH_STICK_RADIUS } from "./touch.ts";

// FakeCanvas: 800x600 at (100, 50); the left half ends at clientX 500.
const touch = (pointerId: number, clientX: number, clientY: number) => ({
  pointerType: "touch",
  pointerId,
  clientX,
  clientY,
});

function setup(deadzone = 0) {
  const t = createTestInput({ deadzone });
  const canvas = new FakeCanvas();
  const sticks: [number, number, boolean][] = [];
  const detach = attachTouch(t.input, canvas, {
    deadzone,
    onStick: (x, y, active) => sticks.push([x, y, active]),
  });
  return { ...t, canvas, sticks, detach };
}

Deno.test("touch: a drag starting in the left half is Touch.Stick (radius 60 px, y+ = up)", () => {
  const t = setup();
  const down = t.canvas.dispatch("pointerdown", touch(1, 200, 400));
  assert(down.defaultPrevented);
  assertEquals(t.input.device, "touch");
  t.canvas.dispatch("pointermove", touch(1, 200 + TOUCH_STICK_RADIUS / 2, 400));
  t.frame(1, () => assertEquals(t.input.axis("move"), { x: 0.5, y: 0 }));
  t.canvas.dispatch("pointermove", touch(1, 200, 400 - 3 * TOUCH_STICK_RADIUS));
  t.frame(1, () => assertEquals(t.input.axis("move"), { x: 0, y: 1 }));
  t.canvas.dispatch("pointerup", touch(1, 200, 400));
  t.frame(1, () => assertEquals(t.input.axis("move"), { x: 0, y: 0 }));
  assertEquals(t.sticks[0], [0, 0, true]);
  assertEquals(t.sticks.at(-1), [0, 0, false]);
});

Deno.test("touch: the stick uses the radial deadzone", () => {
  const t = setup(0.15);
  t.canvas.dispatch("pointerdown", touch(1, 200, 400));
  t.canvas.dispatch("pointermove", touch(1, 205, 400));
  t.frame(1, () => assertEquals(t.input.axis("move"), { x: 0, y: 0 }));
});

Deno.test("touch: a drag starting in the right half is Touch.Drag in pixels per Frame", () => {
  const t = setup();
  t.canvas.dispatch("pointerdown", touch(2, 700, 300));
  t.canvas.dispatch("pointermove", touch(2, 710, 290));
  t.canvas.dispatch("pointermove", touch(2, 712, 295));
  t.frame(1, () => assertEquals(t.input.axis("look"), { x: 12, y: 5 }));
  t.frame(1, () => assertEquals(t.input.axis("look"), { x: 0, y: 0 }));
  t.canvas.dispatch("pointerup", touch(2, 712, 295));
  t.canvas.dispatch("pointermove", touch(2, 800, 295));
  t.frame(1, () => assertEquals(t.input.axis("look"), { x: 0, y: 0 }));
});

Deno.test("touch: stick and drag work at the same time with two thumbs", () => {
  const t = setup();
  t.canvas.dispatch("pointerdown", touch(1, 200, 400));
  t.canvas.dispatch("pointerdown", touch(2, 700, 300));
  t.canvas.dispatch("pointermove", touch(1, 200 - TOUCH_STICK_RADIUS, 400));
  t.canvas.dispatch("pointermove", touch(2, 704, 300));
  t.frame(1, () => {
    assertEquals(t.input.axis("move"), { x: -1, y: 0 });
    assertEquals(t.input.axis("look"), { x: 4, y: 0 });
    assertEquals(t.input.axis("zoom"), 0);
  });
});

Deno.test("touch: a second finger in the right half turns the drag into Touch.Pinch", () => {
  const t = setup();
  t.canvas.dispatch("pointerdown", touch(2, 600, 300));
  t.canvas.dispatch("pointerdown", touch(3, 700, 300));
  t.canvas.dispatch("pointermove", touch(3, 700 + TOUCH_PINCH_STEP / 2, 300));
  t.canvas.dispatch("pointermove", touch(2, 600 - TOUCH_PINCH_STEP / 2, 300));
  t.frame(1, () => {
    assertAlmostEquals(t.input.axis("zoom"), 1);
    assertEquals(t.input.axis("look"), { x: 0, y: 0 });
  });
  t.canvas.dispatch("pointermove", touch(3, 700, 300));
  t.frame(1, () => assertAlmostEquals(t.input.axis("zoom"), -0.5));
  // Lifting one finger hands the drag to the other.
  t.canvas.dispatch("pointerup", touch(3, 700, 300));
  t.canvas.dispatch("pointermove", touch(2, 560, 300));
  t.frame(1, () => assertEquals(t.input.axis("look"), { x: 10, y: 0 }));
});

Deno.test("touch: mouse pointers are ignored; touch-action is none while attached", () => {
  const t = setup();
  assertEquals(t.canvas.style.touchAction, "none");
  t.canvas.dispatch("pointerdown", { ...touch(1, 200, 400), pointerType: "mouse" });
  t.canvas.dispatch("pointermove", { ...touch(1, 300, 400), pointerType: "mouse" });
  t.frame(1, () => assertEquals(t.input.axis("move"), { x: 0, y: 0 }));
  t.detach();
  assertEquals(t.canvas.style.touchAction, "");
});

Deno.test("touch: detach removes every listener and recentres the stick", () => {
  const t = setup();
  t.canvas.dispatch("pointerdown", touch(1, 200, 400));
  t.canvas.dispatch("pointermove", touch(1, 260, 400));
  t.detach();
  assertEquals(t.canvas.listenerCount(), 0);
  t.frame(1, () => assertEquals(t.input.axis("move"), { x: 0, y: 0 }));
  assertEquals(t.sticks.at(-1), [0, 0, false]);
});

Deno.test("touch: the canvas rect is read once per pointerdown, never per pointermove", () => {
  const t = setup();
  t.canvas.dispatch("pointerdown", touch(1, 200, 400));
  t.canvas.dispatch("pointerdown", touch(2, 700, 300));
  for (let step = 1; step <= 20; step++) {
    t.canvas.dispatch("pointermove", touch(1, 200 + step, 400));
    t.canvas.dispatch("pointermove", touch(2, 700 + step, 300));
  }
  assertEquals(t.canvas.rectReads, 2);
});
