import {
  assert,
  assertAlmostEquals,
  assertEquals,
  assertStrictEquals,
  assertThrows,
} from "@std/assert";
import { isToyArtError, type ToyArtError, type World } from "@toyart/core";
import { getGameInput } from "./input_state.ts";
import { createTestInput } from "./testing/fakes.ts";

function thrown(fn: () => unknown): ToyArtError {
  const error = assertThrows(fn);
  assert(isToyArtError(error), String(error));
  return error;
}

/** Tick-view edges of `jump` for every Tick of one Frame. */
function tickEdges(
  t: ReturnType<typeof createTestInput>,
  ticks: number,
): { pressed: boolean; released: boolean; held: boolean }[] {
  const seen: { pressed: boolean; released: boolean; held: boolean }[] = [];
  t.frame(ticks, () => {
    seen.push({
      pressed: t.input.pressed("jump"),
      released: t.input.released("jump"),
      held: t.input.held("jump"),
    });
  });
  return seen;
}

Deno.test("Tick latching: a tap between two Ticks is pressed and released in the next Tick", () => {
  const t = createTestInput();
  t.input.setButton("Space", true);
  t.input.setButton("Space", false);
  assertEquals(tickEdges(t, 1), [{ pressed: true, released: true, held: false }]);
  assertEquals(tickEdges(t, 1), [{ pressed: false, released: false, held: false }]);
});

Deno.test("Tick latching: a tap during Frames that run no Tick reaches the next Tick", () => {
  const t = createTestInput();
  t.input.setButton("Space", true);
  t.frame(0);
  t.input.setButton("Space", false);
  t.frame(0);
  assertEquals(tickEdges(t, 1), [{ pressed: true, released: true, held: false }]);
});

Deno.test("Tick latching: a press is reported once, in the first of several Ticks", () => {
  const t = createTestInput();
  t.input.setButton("Space", true);
  assertEquals(tickEdges(t, 3), [
    { pressed: true, released: false, held: true },
    { pressed: false, released: false, held: true },
    { pressed: false, released: false, held: true },
  ]);
  t.input.setButton("Space", false);
  assertEquals(tickEdges(t, 2), [
    { pressed: false, released: true, held: false },
    { pressed: false, released: false, held: false },
  ]);
});

Deno.test("Frame edges and Tick edges are separate: each view sees each transition once", () => {
  const t = createTestInput();
  t.input.setButton("KeyE", true);
  t.frame(0);
  assertEquals([t.input.pressed("interact"), t.input.held("interact")], [true, true]);
  t.frame(1, () => assert(t.input.pressed("interact"), "Tick view: first latch since the press"));
  assertEquals(t.input.pressed("interact"), false, "Frame view: already reported");
  assertEquals(t.input.held("interact"), true);
});

Deno.test("several Bindings of one Action: held while any is down, no extra edges", () => {
  const t = createTestInput();
  t.input.setButton("Space", true);
  t.frame(1);
  t.input.setButton("Gamepad.South", true);
  t.input.setButton("Space", false);
  assertEquals(tickEdges(t, 1), [{ pressed: false, released: false, held: true }]);
  t.input.setButton("Gamepad.South", false);
  assertEquals(tickEdges(t, 1), [{ pressed: false, released: true, held: false }]);
});

Deno.test("value: 0/1 for digital controls, the analog value for triggers", () => {
  const t = createTestInput({ actions: { jump: ["Space", "Gamepad.R2"] } });
  t.input.setButton("Gamepad.R2", false, 0.3);
  t.frame(1);
  assertEquals([t.input.held("jump"), t.input.value("jump")], [false, 0.3]);
  t.inTick(() => assertEquals(t.input.value("jump"), 0.3));
  t.input.setButton("Space", true);
  t.frame(0);
  assertEquals(t.input.value("jump"), 1);
});

Deno.test("injection: press(a, { ticks: 1 }) gives pressed+held in the next Tick, released in the one after", () => {
  const t = createTestInput();
  t.input.press("jump", { ticks: 1 });
  assertEquals(t.input.held("jump"), false, "applies from the next poll");
  assertEquals(tickEdges(t, 1), [{ pressed: true, released: false, held: true }]);
  assertEquals(t.input.value("jump"), 1, "Frame view while injected");
  assertEquals(tickEdges(t, 1), [{ pressed: false, released: true, held: false }]);
  assertEquals(t.input.released("jump"), true, "Frame view reverts at the next poll");
  assertEquals(tickEdges(t, 1), [{ pressed: false, released: false, held: false }]);
});

Deno.test("injection: { ticks: n } covers exactly the next n Ticks, whatever the Frames", () => {
  const t = createTestInput();
  t.input.press("jump", { ticks: 3 });
  t.frame(0);
  const held = [...tickEdges(t, 2), ...tickEdges(t, 0), ...tickEdges(t, 4)].map((e) => e.held);
  assertEquals(held, [true, true, true, false, false, false]);
});

Deno.test("injection: without ticks it lasts until release(); release() reverts to the devices", () => {
  const t = createTestInput();
  t.input.press("jump");
  assertEquals(tickEdges(t, 30).filter((e) => e.held).length, 30);
  t.input.release("jump");
  assertEquals(tickEdges(t, 1), [{ pressed: false, released: true, held: false }]);
});

Deno.test("injection overrides devices; ending it while a device holds the Action gives no edge", () => {
  const t = createTestInput();
  t.input.setButton("Space", true);
  t.input.press("jump", { ticks: 1 });
  assertEquals(tickEdges(t, 1), [{ pressed: true, released: false, held: true }]);
  assertEquals(tickEdges(t, 1), [{ pressed: false, released: false, held: true }]);
  t.input.setButton("Space", false);
  assertEquals(tickEdges(t, 1), [{ pressed: false, released: true, held: false }]);
});

Deno.test("injection: device taps while injected are masked", () => {
  const t = createTestInput();
  t.input.press("jump", { ticks: 2 });
  t.frame(1);
  t.input.setButton("Space", true);
  t.input.setButton("Space", false);
  assertEquals(tickEdges(t, 1), [{ pressed: false, released: false, held: true }]);
});

Deno.test("injection: clear() ends every Action and Axis injection", () => {
  const t = createTestInput();
  t.input.press("jump");
  t.input.press("interact");
  t.input.setAxis("move", { x: 1, y: 0 });
  t.frame(1);
  t.input.clear();
  t.frame(1, () => {
    assertEquals([t.input.held("jump"), t.input.held("interact")], [false, false]);
    assertEquals(t.input.axis("move"), { x: 0, y: 0 });
  });
});

Deno.test("setAxis(move, v, { ticks: 60 }) affects exactly 60 Ticks; Frame view follows", () => {
  const t = createTestInput();
  t.input.setAxis("move", { x: 1, y: 0 }, { ticks: 60 });
  assertEquals(t.input.axis("move"), { x: 0, y: 0 }, "not before the next poll");
  const xs: number[] = [];
  t.frame(60, () => xs.push(t.input.axis("move").x));
  assertEquals(xs.length, 60);
  assert(xs.every((x) => x === 1));
  assertEquals(t.input.axis("move"), { x: 1, y: 0 }, "Frame view of this Frame");
  t.frame(1, () => assertEquals(t.input.axis("move"), { x: 0, y: 0 }));
  assertEquals(t.input.axis("move"), { x: 0, y: 0 });
});

Deno.test("setAxis on a 1D Axis takes a number; axis() returns a number", () => {
  const t = createTestInput();
  t.input.setAxis("zoom", -0.5, { ticks: 1 });
  t.frame(1, () => assertEquals(t.input.axis("zoom"), -0.5));
  t.frame(1, () => assertEquals(t.input.axis("zoom"), 0));
});

Deno.test("axis() returns the same reused object for 2D Axes", () => {
  const t = createTestInput();
  t.input.setAxis("move", { x: 0, y: 1 });
  t.frame(1);
  const first = t.input.axis("move");
  t.frame(1);
  assertStrictEquals(t.input.axis("move"), first);
});

Deno.test("TAE3004: injected values of the wrong shape or non-finite", () => {
  const t = createTestInput();
  const bad: [string, unknown][] = [
    ["move", 1],
    ["move", null],
    ["move", { x: 1 }],
    ["move", { x: Number.NaN, y: 0 }],
    ["move", { x: 0, y: Infinity }],
    ["zoom", { x: 1, y: 0 }],
    ["zoom", Number.NaN],
    ["zoom", "1"],
  ];
  for (const [axis, value] of bad) {
    const error = thrown(() => t.input.setAxis(axis as never, value as never));
    assertEquals(error.code, "TAE3004", `${axis} ${JSON.stringify(value)}`);
  }
  assert(thrown(() => t.input.setAxis("zoom", { x: 1 } as never)).message.includes("1D Axis"));
});

Deno.test("TAE3001: unknown Action and Axis names, with did-you-mean", () => {
  const t = createTestInput();
  const press = thrown(() => t.input.press("jmup" as never));
  assertEquals(press.code, "TAE3001");
  assert(press.message.includes('Did you mean "jump"?'), press.message);
  assertEquals(thrown(() => t.input.pressed("dash" as never)).code, "TAE3001");
  assertEquals(thrown(() => t.input.release("dash" as never)).code, "TAE3001");
  const axis = thrown(() => t.input.setAxis("mvoe" as never, { x: 1, y: 0 } as never));
  assertEquals(axis.code, "TAE3001");
  assert(axis.message.includes("Axis"), axis.message);
  assertEquals(thrown(() => t.input.axis("look2" as never)).code, "TAE3001");
});

Deno.test("an Action added through the options is usable at runtime", () => {
  const t = createTestInput({ actions: { dash: ["ShiftLeft"] } as never });
  t.input.setButton("ShiftLeft", true);
  t.frame(1, () => assert(t.input.pressed("dash" as never)));
});

Deno.test("TAE3005: InjectOptions.ticks must be a non-negative safe integer", () => {
  const t = createTestInput();
  for (const ticks of [-1, 1.5, Number.NaN, Infinity]) {
    assertEquals(thrown(() => t.input.press("jump", { ticks })).code, "TAE3005", String(ticks));
    assertEquals(
      thrown(() => t.input.setAxis("move", { x: 1, y: 0 }, { ticks })).code,
      "TAE3005",
    );
  }
  t.input.press("jump", { ticks: 0 });
  t.frame(1, () => assertEquals(t.input.held("jump"), false));
});

Deno.test("key composites: WASD diagonals are normalized to length 1", () => {
  const t = createTestInput();
  t.input.setButton("KeyW", true);
  t.input.setButton("KeyD", true);
  t.frame(1, () => {
    const move = t.input.axis("move");
    assertAlmostEquals(move.x, Math.SQRT1_2);
    assertAlmostEquals(move.y, Math.SQRT1_2);
  });
  t.input.setButton("KeyW", false);
  t.input.setButton("KeyA", true);
  t.frame(0);
  assertEquals(t.input.axis("move"), { x: 0, y: 0 }, "left and right cancel");
  t.input.setButton("Minus", true);
  t.frame(0);
  assertEquals(t.input.axis("zoom"), -1);
});

Deno.test("combining Axis Bindings: the largest magnitude wins", () => {
  const t = createTestInput();
  t.input.setButton("ArrowUp", true);
  t.input.setVector("Gamepad.LeftStick", 0.5, 0);
  t.frame(0);
  assertEquals(t.input.axis("move"), { x: 0, y: 1 }, "keys (1) beat the stick (0.5)");
  t.input.setButton("ArrowUp", false);
  t.input.setButton("ArrowLeft", true);
  t.input.setButton("ArrowDown", true);
  t.input.setVector("Gamepad.LeftStick", 0.2, 0.2);
  t.input.setVector("Touch.Stick", 0, -0.9);
  t.frame(0);
  assertAlmostEquals(t.input.axis("move").x, -Math.SQRT1_2);
  t.input.setVector("Touch.Stick", 0, 0);
  t.input.setButton("ArrowLeft", false);
  t.input.setButton("ArrowDown", false);
  t.frame(0);
  assertEquals(t.input.axis("move"), { x: 0.2, y: 0.2 });
});

Deno.test("relative controls: Frame view per Frame, Tick view accumulated since the previous latch", () => {
  const t = createTestInput();
  t.input.addDelta2d("Mouse.Delta", 3, -1);
  t.frame(0);
  assertEquals(t.input.axis("look"), { x: 3, y: -1 });
  t.input.addDelta2d("Mouse.Delta", 2, 0);
  const ticks: { x: number; y: number }[] = [];
  t.frame(2, () => ticks.push({ ...t.input.axis("look") }));
  assertEquals(
    ticks,
    [{ x: 5, y: -1 }, { x: 0, y: 0 }],
    "first Tick gets everything since the last latch",
  );
  assertEquals(t.input.axis("look"), { x: 2, y: 0 });
  t.frame(0);
  assertEquals(t.input.axis("look"), { x: 0, y: 0 });
  t.input.addDelta1d("Mouse.Wheel", 1);
  t.input.addDelta1d("Mouse.Wheel", 1);
  t.frame(1, () => assertEquals(t.input.axis("zoom"), 2));
});

Deno.test("device reports the device used last", () => {
  const t = createTestInput();
  assertEquals(t.input.device, "none");
  t.input.noteDevice("gamepad");
  assertEquals(t.input.device, "gamepad");
  t.input.noteDevice("touch");
  assertEquals(t.input.device, "touch");
});

Deno.test("Frame view in frame phases and outside phases, Tick view in every Tick phase", () => {
  const t = createTestInput();
  t.input.setButton("Space", true);
  t.frame(0);
  for (const phase of ["input", "preRender", "render", "postRender", null] as const) {
    t.world.phase = phase;
    assertEquals(t.input.held("jump"), true, String(phase));
  }
  for (const phase of ["preTick", "tick", "postTick"] as const) {
    t.world.phase = phase;
    assertEquals(t.input.held("jump"), false, `${phase}: nothing latched yet`);
  }
});

Deno.test("getGameInput returns the input Resource with its injection methods", () => {
  const t = createTestInput();
  const requested: string[] = [];
  const world = {
    resource(name: string) {
      requested.push(name);
      return t.input;
    },
  } as unknown as World;
  const game = getGameInput(world);
  assertStrictEquals(game, t.input);
  assertEquals(requested, ["input"]);
  game.press("jump", { ticks: 1 });
  t.frame(1, () => assert(t.input.pressed("jump")));
});
