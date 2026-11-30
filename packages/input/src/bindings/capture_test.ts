import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { attachGamepads } from "../devices/gamepad.ts";
import { attachKeyboard } from "../devices/keyboard.ts";
import { createTestInput, FakeEventTarget, FakeGamepad } from "../testing/fakes.ts";
import type { GamepadLike } from "../devices/device_targets.ts";
import type { CaptureOptions } from "./capture.ts";

/** A test input with the keyboard adapter on a fake window and one fake pad. */
function setup() {
  const t = createTestInput();
  const window = new FakeEventTarget();
  attachKeyboard(t.input, window);
  const pad = new FakeGamepad();
  const pads: GamepadLike[] = [pad];
  attachGamepads(t.input, () => pads, { deadzone: 0.15 });
  return { ...t, window, pad };
}

/** Start a capture and report its result synchronously once settled. */
function capture(t: ReturnType<typeof setup>, options?: CaptureOptions) {
  const state: { done: boolean; value: unknown } = { done: false, value: undefined };
  t.input.captureNext(options).then((value) => {
    state.done = true;
    state.value = value;
  });
  return state;
}

Deno.test("capture: resolves the next key, pushes blocked while waiting, preventDefaults the key", async () => {
  const t = setup();
  const result = capture(t);
  assertEquals(t.input.contexts.stack, ["gameplay", "blocked"]);
  const event = t.window.dispatch("keydown", { code: "KeyK" });
  assert(event.defaultPrevented);
  await Promise.resolve();
  assertEquals(result, { done: true, value: "KeyK" });
  assertEquals(t.input.contexts.stack, ["gameplay"]);
  assertEquals(t.input.capture, null);
});

Deno.test("capture: unbound keys count; keys outside KeyCode and auto-repeats are ignored", async () => {
  const t = setup();
  const result = capture(t);
  t.window.dispatch("keydown", { code: "MetaLeft" });
  t.window.dispatch("keydown", { code: "PrintScreen" });
  t.window.dispatch("keydown", { code: "Space", repeat: true });
  await Promise.resolve();
  assertEquals(result.done, false);
  t.window.dispatch("keydown", { code: "Numpad7" });
  await Promise.resolve();
  assertEquals(result.value, "Numpad7");
});

Deno.test("capture: a lone modifier resolves on keyup; a modifier chord binds the chord (M08 §16.1)", async () => {
  const t = setup();
  const lone = capture(t);
  t.window.dispatch("keydown", { code: "ShiftLeft" });
  await Promise.resolve();
  assertEquals(lone.done, false, "not on keydown");
  assert(t.window.dispatch("keyup", { code: "ShiftLeft" }).defaultPrevented);
  await Promise.resolve();
  assertEquals(lone.value, "ShiftLeft");
  const chord = capture(t);
  t.window.dispatch("keydown", { code: "ControlLeft" });
  t.window.dispatch("keydown", { code: "KeyJ" });
  t.window.dispatch("keyup", { code: "ControlLeft" });
  await Promise.resolve();
  assertEquals(chord.value, "Control+KeyJ");
  const flagged = capture(t);
  t.window.dispatch("keydown", {
    code: "KeyZ",
    ctrlKey: true,
    altKey: false,
    shiftKey: true,
    metaKey: false,
  });
  await Promise.resolve();
  assertEquals(flagged.value, "Control+Shift+KeyZ", "the event's modifier flags win");
});

Deno.test("capture: every cancel path resolves null", async () => {
  const cases: [string, (t: ReturnType<typeof setup>) => void][] = [
    ["Escape", (t) => t.window.dispatch("keydown", { code: "Escape" })],
    ["gamepad Start", (t) => {
      t.pad.set(9, true);
      t.frame(0);
    }],
    ["touch pointer", (t) => t.window.dispatch("pointerdown", { pointerType: "touch" })],
    ["pointer elsewhere", (t) => t.window.dispatch("pointerdown", { pointerType: "mouse" })],
    ["window blur", (t) => t.window.dispatch("blur")],
    ["hidden page", (t) => {
      t.window.dispatch("visibilitychange", { target: { visibilityState: "hidden" } });
    }],
    ["timeout", (t) => {
      t.clock.realDelta = 5;
      t.frame(0);
      t.frame(0);
    }],
  ];
  for (const [name, cancel] of cases) {
    const t = setup();
    const result = capture(t);
    cancel(t);
    await Promise.resolve();
    assertEquals(result, { done: true, value: null }, name);
    assertEquals(t.input.contexts.stack, ["gameplay"], name);
  }
  const t = setup();
  const controller = new AbortController();
  const aborted = capture(t, { signal: controller.signal });
  controller.abort();
  await Promise.resolve();
  assertEquals(aborted.value, null, "signal");
  const already = capture(t, { signal: controller.signal });
  await Promise.resolve();
  assertEquals(already.value, null, "an aborted signal cancels at once");
  assertEquals(t.input.contexts.stack, ["gameplay"]);
});

Deno.test("capture: gamepad buttons (directional ones too) resolve on a fresh press edge", async () => {
  const t = setup();
  t.pad.set(0, true); // South already down when the capture starts
  t.frame(0);
  const result = capture(t);
  t.frame(0);
  await Promise.resolve();
  assertEquals(result.done, false, "a control already down is ignored");
  t.pad.set(13, true);
  t.frame(0);
  await Promise.resolve();
  assertEquals(result.value, "Gamepad.DPadDown");
  const stick = capture(t);
  t.pad.axes = [-1, 0, 0, 0];
  t.frame(0);
  await Promise.resolve();
  assertEquals(stick.value, "Gamepad.LeftStickLeft");
});

Deno.test("capture: the device filter ignores other kinds; cancel controls still cancel", async () => {
  const t = setup();
  const padOnly = capture(t, { devices: ["gamepad"] });
  t.window.dispatch("keydown", { code: "KeyK" });
  await Promise.resolve();
  assertEquals(padOnly.done, false);
  t.pad.set(3, true);
  t.frame(0);
  await Promise.resolve();
  assertEquals(padOnly.value, "Gamepad.North");
  const keysOnly = capture(t, { devices: ["keyboardMouse"] });
  t.pad.set(1, true);
  t.frame(0);
  await Promise.resolve();
  assertEquals(keysOnly.done, false);
  t.window.dispatch("keydown", { code: "Escape" });
  await Promise.resolve();
  assertEquals(keysOnly.value, null);
});

Deno.test("capture: mouse buttons only on pointerTarget with a mouse pointer", async () => {
  const t = setup();
  const cell = new FakeEventTarget();
  const result = capture(t, { pointerTarget: cell });
  const down = cell.dispatch("pointerdown", { pointerType: "mouse", button: 2 });
  t.window.dispatch("pointerdown", down); // the same event bubbles to the window afterwards
  assert(down.defaultPrevented);
  await Promise.resolve();
  assertEquals(result.value, "Mouse.Right");
  assertEquals(cell.listenerCount(), 0, "the listener is removed when the capture ends");
  const pen = capture(t, { pointerTarget: cell });
  cell.dispatch("pointerdown", { pointerType: "pen", button: 0 });
  await Promise.resolve();
  assertEquals(pen.value, null);
});

Deno.test("capture: TAE3013 while pending, TAE3005 for bad options; the pressed key stays suppressed", async () => {
  const t = setup();
  const first = capture(t);
  const busy = assertThrows(() => t.input.captureNext());
  assert(isToyArtError(busy));
  assertEquals(busy.code, "TAE3013");
  const bad = assertThrows(() => createTestInput().input.captureNext({ timeoutSeconds: 0 }));
  assert(isToyArtError(bad));
  assertEquals(bad.code, "TAE3005");
  // Space resolves the capture; Space is jump, but it is suppressed until it goes up.
  t.window.dispatch("keydown", { code: "Space" });
  await Promise.resolve();
  assertEquals(first.value, "Space");
  t.frame(1, () => assertEquals(t.input.held("jump"), false));
  t.window.dispatch("keyup", { code: "Space" });
  t.window.dispatch("keydown", { code: "Space" });
  t.frame(1, () => assert(t.input.pressed("jump")));
});

Deno.test("capture: endCapture and cancelCapture are the runtime seams", async () => {
  const t = setup();
  const ended = capture(t);
  t.input.endCapture("KeyQ");
  await Promise.resolve();
  assertEquals(ended.value, "KeyQ");
  const cancelled = capture(t);
  t.input.cancelCapture();
  await Promise.resolve();
  assertEquals(cancelled.value, null);
  t.input.cancelCapture();
});

Deno.test("capture: an abort inside a Tick phase ends the capture at the next poll, never throwing", async () => {
  const t = setup();
  const controller = new AbortController();
  const result = capture(t, { signal: controller.signal });
  t.world.phase = "tick";
  controller.abort();
  t.world.phase = null;
  await Promise.resolve();
  assertEquals(result.done, false, "deferred: blocked may not be released inside a Tick");
  assertEquals(t.input.contexts.stack, ["gameplay", "blocked"]);
  t.frame(0);
  await Promise.resolve();
  assertEquals(result, { done: true, value: null });
  assertEquals(t.input.contexts.stack, ["gameplay"]);
  assertEquals(t.input.capture, null);
  t.window.dispatch("keydown", { code: "Space" });
  t.frame(0);
  assert(t.input.pressed("jump"), "Actions work again");
});

Deno.test("capture: an unbound pad button that resolved a capture stays suppressed after a rebind to it", async () => {
  const t = setup();
  t.frame(0);
  const result = capture(t, { devices: ["gamepad"] });
  t.pad.set(3, true); // Gamepad.North, which no default Binding reads
  t.frame(0);
  await Promise.resolve();
  assertEquals(result.value, "Gamepad.North");
  t.input.bindings.rebind("jump", "Gamepad.North");
  t.frame(0);
  assertEquals(t.input.pressed("jump"), false, "held through the rebind: no press");
  assertEquals(t.input.held("jump"), false);
  t.pad.set(3, false);
  t.frame(0);
  t.pad.set(3, true);
  t.frame(0);
  assert(t.input.pressed("jump"), "a fresh press drives jump");
});
