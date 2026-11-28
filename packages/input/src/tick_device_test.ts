import { assertEquals } from "@std/assert";
import { createSimulation } from "@toyart/core";
import { createInputPlugin } from "./input_plugin.ts";
import { getGameInput } from "./input_state.ts";
import { createTestInput } from "./testing/fakes.ts";

Deno.test("tickDevice is 'none' until a device was used, and headless Games keep it at 'none'", () => {
  const t = createTestInput();
  assertEquals(t.input.tickDevice, "none");
  t.input.press("jump");
  t.frame(3);
  assertEquals(t.input.tickDevice, "none", "injection is not a device");

  const simulation = createSimulation({ plugins: [createInputPlugin({ devices: "none" })] });
  simulation.step(5);
  assertEquals(getGameInput(simulation.world).tickDevice, "none");
  simulation.dispose();
});

Deno.test("tickDevice changes only at input.latch; device changes at once", () => {
  const t = createTestInput();
  t.input.noteDevice("gamepad");
  assertEquals(t.input.device, "gamepad");
  assertEquals(t.input.tickDevice, "none", "not latched yet");
  t.frame(0);
  assertEquals(t.input.tickDevice, "none", "a Frame without Ticks latches nothing");
  t.frame(1, () => assertEquals(t.input.tickDevice, "gamepad"));
  assertEquals(t.input.tickDevice, "gamepad");
});

Deno.test("tickDevice is stable for the whole Tick even when the device changes mid-Tick", () => {
  const t = createTestInput();
  t.input.noteDevice("keyboardMouse");
  const seen: string[] = [];
  t.frame(2, () => {
    seen.push(t.input.tickDevice);
    t.input.noteDevice("touch");
    seen.push(t.input.tickDevice);
  });
  assertEquals(seen, ["keyboardMouse", "keyboardMouse", "touch", "touch"]);
});

Deno.test("frame-phase reads of tickDevice see the last latched value", () => {
  const t = createTestInput();
  t.input.noteDevice("touch");
  t.frame(1);
  t.input.noteDevice("gamepad");
  t.world.phase = "render";
  assertEquals(t.input.device, "gamepad");
  assertEquals(t.input.tickDevice, "touch");
  t.world.phase = null;
  t.frame(1);
  assertEquals(t.input.tickDevice, "gamepad");
});
