import { assert, assertEquals } from "@std/assert";
import { createTestInput } from "../testing/fakes.ts";

Deno.test("liveness: losing the context gives exactly one released edge in the Frame and the Tick view", () => {
  const t = createTestInput();
  const { input } = t;
  input.setButton("Space", true);
  t.frame(1);
  input.contexts.push("menu");
  const frameEdges: boolean[] = [];
  const tickEdges: boolean[] = [];
  for (let i = 0; i < 3; i++) {
    t.frame(1, () => tickEdges.push(input.released("jump")));
    frameEdges.push(input.released("jump"));
  }
  assertEquals(frameEdges, [true, false, false]);
  assertEquals(tickEdges, [true, false, false]);
});

Deno.test("liveness: a press that has not reached a view yet is dropped by the switch", () => {
  const t = createTestInput();
  const { input } = t;
  input.setButton("Space", true); // between Frames: not polled or latched yet
  input.contexts.push("menu");
  t.frame(1, () => {
    assertEquals(input.pressed("jump"), false, "Tick code never sees the stale press");
    assertEquals(input.released("jump"), false, "nor a release of a press it never saw");
  });
  assertEquals(input.pressed("jump"), false);
});

Deno.test("liveness: back to live, transitions counted meanwhile never surface (both views)", () => {
  const t = createTestInput();
  const { input } = t;
  const release = input.contexts.push("menu");
  input.setButton("Space", true);
  input.setButton("Space", false);
  t.frame(1);
  release();
  t.frame(1, () => {
    assertEquals(input.pressed("jump"), false);
    assertEquals(input.released("jump"), false);
  });
  assertEquals(input.pressed("jump"), false);
  assertEquals(input.released("jump"), false);
  input.setButton("Space", true);
  t.frame(1, () => assert(input.pressed("jump")));
});

Deno.test("liveness: a not-live Axis reads 0 and relative controls are drained, not carried", () => {
  const t = createTestInput();
  const { input } = t;
  const release = input.contexts.push("menu");
  input.addDelta2d("Mouse.Delta", 40, 0);
  t.frame(1, () => assertEquals(input.axis("look"), { x: 0, y: 0 }));
  assertEquals(input.axis("look"), { x: 0, y: 0 });
  // Ticks held: the Tick accumulator would grow for the whole pause.
  input.addDelta2d("Mouse.Delta", 300, 0);
  t.frame(0);
  input.addDelta2d("Mouse.Delta", 300, 0);
  release();
  t.frame(1, () => assertEquals(input.axis("look"), { x: 0, y: 0 }, "drained at the switch"));
  input.addDelta2d("Mouse.Delta", 5, 0);
  t.frame(1, () => assertEquals(input.axis("look"), { x: 5, y: 0 }));
});

Deno.test("liveness: injections and replays ignore contexts", () => {
  const t = createTestInput();
  const { input } = t;
  input.contexts.push("menu");
  input.press("jump", { ticks: 1 });
  input.setAxis("move", { x: 1, y: 0 }, { ticks: 1 });
  t.frame(1, () => {
    assert(input.pressed("jump"));
    assertEquals(input.axis("move"), { x: 1, y: 0 });
  });
  t.frame(1, () => assert(input.released("jump")));
});

Deno.test("liveness: releaseAll releases every Action once and suppresses held controls; the stack stays", () => {
  const t = createTestInput();
  const { input } = t;
  input.setButton("Space", true);
  input.setButton("KeyD", true);
  t.frame(1);
  input.releaseAll();
  assertEquals(input.contexts.stack, ["gameplay"]);
  t.frame(1, () => {
    assert(input.released("jump"));
    assertEquals(input.axis("move"), { x: 0, y: 0 });
  });
  t.frame(1, () => assertEquals(input.held("jump"), false));
  input.setButton("Space", false);
  input.setButton("Space", true);
  t.frame(1, () => assert(input.pressed("jump")));
});
