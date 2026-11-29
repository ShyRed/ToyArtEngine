import { assertEquals } from "@std/assert";
import { createSimulation, type World } from "@toyart/core";
import { createInputPlugin } from "../input_plugin.ts";
import type { InputRuntime } from "../input_runtime.ts";
import {
  createTestInput,
  FakeCanvas,
  FakeEventTarget,
  FakeGamepad,
  fakeOverlay,
} from "../testing/fakes.ts";
import { attachDevices } from "./attach_devices.ts";
import type { GamepadLike, KeyboardScope } from "./device_targets.ts";

function attach(
  input: InputRuntime,
  options: { isTouchDevice: boolean; keyboardScope?: KeyboardScope },
) {
  const world = { resource: (_name: string) => input } as unknown as World;
  const keyboard = new FakeEventTarget();
  const pads: (GamepadLike | null)[] = [];
  const detach = attachDevices(world, {
    keyboard,
    pointer: new FakeCanvas(),
    overlay: fakeOverlay() as unknown as HTMLElement,
    getGamepads: () => pads,
    isTouchDevice: options.isTouchDevice,
    keyboardScope: options.keyboardScope,
  });
  return { keyboard, pads, detach };
}

Deno.test("Active Device (INP-09): deviceVersion increments exactly once per change", () => {
  const t = createTestInput();
  const { keyboard, pads } = attach(t.input, { isTouchDevice: false });
  assertEquals([t.input.device, t.input.deviceVersion], ["none", 0]);
  keyboard.dispatch("keydown", { code: "KeyD" });
  keyboard.dispatch("keydown", { code: "Space" });
  t.frame(1);
  assertEquals([t.input.device, t.input.deviceVersion], ["keyboardMouse", 1]);
  const pad = new FakeGamepad();
  pads.push(pad);
  pad.set(0, true);
  t.frame(1);
  assertEquals(
    [t.input.device, t.input.deviceVersion],
    ["gamepad", 2],
    "seen in input.poll itself",
  );
  pad.set(1, true);
  t.frame(1);
  assertEquals(t.input.deviceVersion, 2, "same device: no increment");
  keyboard.dispatch("keyup", { code: "Space" });
  keyboard.dispatch("keydown", { code: "Space" });
  assertEquals([t.input.device, t.input.deviceVersion], ["keyboardMouse", 3]);
});

Deno.test("Active Device: defaultDevice is touch while the touch controls are shown, else keyboardMouse", () => {
  const touch = createTestInput();
  const shown = attach(touch.input, { isTouchDevice: true });
  assertEquals(touch.input.defaultDevice, "touch");
  shown.detach();
  assertEquals(touch.input.defaultDevice, "keyboardMouse", "detach restores the default");
  const desktop = createTestInput();
  attach(desktop.input, { isTouchDevice: false });
  assertEquals(desktop.input.defaultDevice, "keyboardMouse");
  const forced = createTestInput({ touchControls: "on" });
  attach(forced.input, { isTouchDevice: false });
  assertEquals(forced.input.defaultDevice, "touch");
  const off = createTestInput({ touchControls: "off" });
  attach(off.input, { isTouchDevice: true });
  assertEquals(off.input.defaultDevice, "keyboardMouse");
});

Deno.test("Active Device: headless Games default to keyboardMouse and never change device", () => {
  const simulation = createSimulation({ plugins: [createInputPlugin({ devices: "none" })] });
  try {
    const input = simulation.world.resource("input");
    simulation.step(3);
    assertEquals(input.device, "none");
    assertEquals(input.defaultDevice, "keyboardMouse");
    assertEquals(input.deviceVersion, 0);
  } finally {
    simulation.dispose();
  }
});

Deno.test("attachDevices passes the KeyboardScope to the keyboard adapter", () => {
  const t = createTestInput();
  const field = { tagName: "INPUT", type: "text" };
  const menu = { contains: (node: unknown) => node === field } as unknown as Element;
  const { keyboard } = attach(t.input, {
    isTouchDevice: false,
    keyboardScope: { menuLayer: () => menu, devLayer: () => null },
  });
  t.input.contexts.push("menu");
  keyboard.dispatch("keydown", { code: "KeyS", target: field });
  t.frame(1);
  assertEquals(t.input.pressed("menuDown"), false, "the text field in the Screen owns its keys");
});
