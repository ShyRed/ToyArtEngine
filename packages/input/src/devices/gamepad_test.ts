import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import { createTestInput, FakeGamepad } from "../testing/fakes.ts";
import type { GamepadLike } from "./device_targets.ts";
import {
  attachGamepads,
  MAX_GAMEPADS,
  STICK_BUTTON_PRESS,
  STICK_BUTTON_RELEASE,
} from "./gamepad.ts";
import { applyRadialDeadzone } from "./radial_deadzone.ts";

function setup(options = {}) {
  const t = createTestInput(options);
  const pads: (GamepadLike | null)[] = [];
  const detach = attachGamepads(t.input, () => pads, { deadzone: t.input.options.deadzone });
  return { ...t, pads, detach };
}

Deno.test("radial deadzone: zero inside, rescaled from 0 at the edge to 1 at full tilt", () => {
  const out = { x: 0, y: 0 };
  assertEquals(applyRadialDeadzone(0.1, 0.1, 0.15, out), { x: 0, y: 0 });
  assertEquals(applyRadialDeadzone(0.15, 0, 0.15, out), { x: 0, y: 0 });
  assertEquals(applyRadialDeadzone(1, 0, 0.15, out), { x: 1, y: 0 });
  applyRadialDeadzone(0.575, 0, 0.15, out);
  assertAlmostEquals(out.x, 0.5);
  applyRadialDeadzone(1, 1, 0.15, out);
  assertAlmostEquals(Math.hypot(out.x, out.y), 1, 1e-12, "length is capped at 1");
  assertAlmostEquals(out.x, out.y);
  applyRadialDeadzone(0, -0.5, 0, out);
  assertEquals(out, { x: 0, y: -0.5 });
});

Deno.test("gamepad: buttons are polled in input.poll and drive Actions with edges", () => {
  const t = setup();
  const pad = new FakeGamepad();
  t.pads.push(pad);
  pad.set(0, true);
  t.frame(1, () => assert(t.input.pressed("jump")));
  assertEquals(t.input.device, "gamepad");
  t.frame(1, () => assertEquals([t.input.pressed("jump"), t.input.held("jump")], [false, true]));
  pad.set(0, false);
  t.frame(1, () => assert(t.input.released("jump")));
  pad.set(2, true);
  t.frame(1, () => assert(t.input.pressed("interact")));
});

Deno.test("gamepad: sticks use the radial deadzone, y+ = up; D-pad is a normalized 2D control", () => {
  const t = setup();
  const pad = new FakeGamepad();
  t.pads.push(pad);
  pad.axes = [0.1, -0.1, 0, 0];
  t.frame(1, () => assertEquals(t.input.axis("move"), { x: 0, y: 0 }));
  pad.axes = [0, -1, 0.575, 0];
  t.frame(1, () => {
    assertEquals(t.input.axis("move"), { x: 0, y: 1 });
    assertAlmostEquals(t.input.axis("look").x, 0.5);
  });
  pad.axes = [0, 0, 0, 0];
  pad.set(12, true).set(15, true);
  t.frame(1, () => {
    const move = t.input.axis("move");
    assertAlmostEquals(move.x, Math.SQRT1_2);
    assertAlmostEquals(move.y, Math.SQRT1_2);
  });
});

Deno.test("gamepad: the deadzone option is honoured", () => {
  const t = setup({ deadzone: 0.5 });
  const pad = new FakeGamepad();
  t.pads.push(pad);
  pad.axes = [0.4, 0, 0, 0];
  t.frame(1, () => assertEquals(t.input.axis("move"), { x: 0, y: 0 }));
  pad.axes = [0.75, 0, 0, 0];
  t.frame(1, () => assertAlmostEquals(t.input.axis("move").x, 0.5));
});

Deno.test("gamepad: triggers count as pressed from 0.5 and report their analog value", () => {
  const t = setup({ actions: { jump: ["Gamepad.R2"], interact: ["Gamepad.L2"] } });
  const pad = new FakeGamepad();
  t.pads.push(pad);
  pad.set(7, false, 0.4);
  t.frame(1, () => assertEquals([t.input.held("jump"), t.input.value("jump")], [false, 0.4]));
  pad.set(7, false, 0.6);
  t.frame(1, () => {
    assert(t.input.pressed("jump"));
    assertEquals(t.input.value("jump"), 0.6);
  });
  pad.set(6, true, 1);
  t.frame(1, () => assert(t.input.held("interact")));
});

Deno.test("gamepad: up to 4 pads combine (any button, largest stick); hot-plug needs nothing", () => {
  const t = setup();
  const a = new FakeGamepad();
  const b = new FakeGamepad();
  t.pads.push(null, a, b);
  a.axes = [0.6, 0, 0, 0];
  b.axes = [0, 1, 0, 0];
  b.set(0, true);
  t.frame(1, () => {
    assertEquals(t.input.axis("move"), { x: 0, y: -1 });
    assert(t.input.held("jump"));
  });
  b.connected = false;
  t.frame(1, () => {
    assertAlmostEquals(t.input.axis("move").x, (0.6 - 0.15) / 0.85);
    assert(t.input.released("jump"));
  });
  // A fifth connected pad is ignored.
  const many = Array.from({ length: MAX_GAMEPADS + 1 }, () => new FakeGamepad());
  many[MAX_GAMEPADS].set(0, true);
  t.pads.splice(0, t.pads.length, ...many);
  t.frame(1, () => assertEquals(t.input.held("jump"), false));
});

Deno.test("gamepad: pads without the standard mapping are skipped, with one info log", () => {
  const logs = captureLogs();
  try {
    const t = setup();
    const pad = new FakeGamepad();
    pad.mapping = "";
    pad.set(0, true);
    t.pads.push(pad);
    t.frame(1, () => assertEquals(t.input.held("jump"), false));
    t.frame(1);
    const infos = logs.records.filter((r) => r.category === "input" && r.level === "info");
    assertEquals(infos.length, 1);
  } finally {
    logs.dispose();
  }
});

Deno.test("gamepad: detach stops polling and releases everything", () => {
  const t = setup();
  const pad = new FakeGamepad();
  t.pads.push(pad);
  pad.set(0, true);
  pad.axes = [1, 0, 0, 0];
  t.frame(1);
  t.detach();
  t.frame(1, () => {
    assertEquals(t.input.held("jump"), false);
    assertEquals(t.input.axis("move"), { x: 0, y: 0 });
  });
});

Deno.test("gamepad: onPadUsed reports the pad index when a pad starts being used", () => {
  const t = createTestInput();
  const used: number[] = [];
  const first = new FakeGamepad();
  const second = new FakeGamepad();
  const pads: (GamepadLike | null)[] = [first, null, second];
  attachGamepads(t.input, () => pads, { deadzone: 0.15, onPadUsed: (i) => used.push(i) });
  t.frame(1);
  assertEquals(used, [], "idle pads are not used");
  second.set(0, true);
  t.frame(1);
  t.frame(1);
  assertEquals(used, [2], "reported once when it starts, not every poll");
  first.axes[0] = 0.1; // inside the deadzone
  t.frame(1);
  first.axes[0] = 0.9;
  t.frame(1);
  second.set(0, false);
  t.frame(1);
  first.axes[0] = 0;
  first.set(14, true); // D-pad left
  t.frame(1);
  second.set(0, true);
  t.frame(1);
  assertEquals(used, [2, 0, 2]);
});

Deno.test("gamepad: acceptPad reads only the accepted pads (the local co-op seam)", () => {
  const t = createTestInput();
  const used: number[] = [];
  const first = new FakeGamepad();
  const second = new FakeGamepad();
  const pads: (GamepadLike | null)[] = [first, second];
  attachGamepads(t.input, () => pads, {
    deadzone: 0.15,
    onPadUsed: (i) => used.push(i),
    acceptPad: (index) => index === 1,
  });
  first.set(0, true);
  first.axes = [0, -1, 0, 0];
  t.frame(1, () => {
    assertEquals(t.input.held("jump"), false, "a rejected pad's button is not read");
    assertEquals(t.input.axis("move"), { x: 0, y: 0 }, "nor its sticks");
  });
  assertEquals(used, [], "a rejected pad never counts as used");
  second.set(0, true);
  t.frame(1, () => assert(t.input.pressed("jump")));
  assertEquals(used, [1]);
});

// ---------------------------------------------------------------- M05 §8.6

Deno.test("gamepad: D-pad arms are button controls that also feed Gamepad.DPad", () => {
  const t = setup({ actions: { jump: ["Gamepad.DPadUp"], interact: ["Gamepad.DPadRight"] } });
  const pad = new FakeGamepad();
  t.pads.push(pad);
  pad.set(12, true).set(15, true);
  t.frame(1, () => {
    assert(t.input.pressed("jump"));
    assert(t.input.pressed("interact"));
    assertAlmostEquals(t.input.axis("move").x, Math.SQRT1_2);
  });
  pad.set(12, false);
  t.frame(1, () => assert(t.input.released("jump")));
});

Deno.test("gamepad: left-stick half-axes press at 0.5 and release below 0.35 (hysteresis)", () => {
  const t = setup({
    actions: { jump: ["Gamepad.LeftStickUp"], interact: ["Gamepad.LeftStickLeft"] },
  });
  const pad = new FakeGamepad();
  t.pads.push(pad);
  // Values are before the 0.15 radial deadzone: raw r gives (r - 0.15) / 0.85.
  const raw = (deflection: number) => deflection * 0.85 + 0.15;
  pad.axes = [0, -raw(0.45), 0, 0];
  t.frame(1, () => assertEquals(t.input.held("jump"), false));
  pad.axes = [0, -raw(0.55), 0, 0];
  t.frame(1, () => assert(t.input.pressed("jump")));
  pad.axes = [0, -raw(0.4), 0, 0];
  t.frame(1, () => assert(t.input.held("jump"), "still held above the release threshold"));
  pad.axes = [0, -raw(0.3), 0, 0];
  t.frame(1, () => assert(t.input.released("jump")));
  pad.axes = [-1, 0, 0, 0];
  t.frame(1, () => assert(t.input.pressed("interact")));
  assertEquals([STICK_BUTTON_PRESS, STICK_BUTTON_RELEASE], [0.5, 0.35]);
  t.detach();
  assertEquals(t.input.isButtonDown("Gamepad.LeftStickLeft"), false);
});

Deno.test("gamepad (default Bindings): D-pad and left stick drive the menu Actions in the menu context", () => {
  const t = setup();
  const pad = new FakeGamepad();
  t.pads.push(pad);
  t.input.contexts.push("menu");
  pad.set(13, true);
  t.frame(1, () => assert(t.input.pressed("menuDown")));
  pad.set(13, false);
  pad.axes = [1, 0, 0, 0];
  t.frame(1, () => assert(t.input.pressed("menuRight")));
  pad.axes = [0, 0, 0, 0];
  pad.set(0, true);
  t.frame(1, () => assert(t.input.pressed("menuConfirm")));
  pad.set(0, false).set(1, true);
  t.frame(1, () => assert(t.input.pressed("menuBack")));
});
