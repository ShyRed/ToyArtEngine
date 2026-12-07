import { assertEquals, assertStrictEquals } from "@std/assert";
import { createTestInput } from "../testing/fakes.ts";

Deno.test("glyphControl (INP-08): the first Binding of the device kind, or null", () => {
  const { input } = createTestInput();
  const bindings = input.bindings;
  assertEquals(bindings.glyphControl("jump", "keyboardMouse"), "Space");
  assertEquals(bindings.glyphControl("jump", "gamepad"), "Gamepad.South");
  assertEquals(bindings.glyphControl("jump", "touch"), "Touch.ButtonA");
  assertEquals(bindings.glyphControl("pause", "touch"), "Touch.Menu");
  assertEquals(bindings.glyphControl("dash", "touch"), null);
  assertEquals(bindings.glyphControl("move", "keyboardMouse"), "WASD");
  assertEquals(bindings.glyphControl("menuUp", "gamepad"), "Gamepad.DPadUp");
  assertEquals(bindings.glyphControl("unknown" as never, "gamepad"), null);
});

Deno.test("glyphControl follows rebinds, presets and resets; returns the stored Binding itself", () => {
  const { input } = createTestInput();
  const bindings = input.bindings;
  bindings.rebind("jump", "KeyK");
  assertEquals(bindings.glyphControl("jump", "keyboardMouse"), "KeyK");
  bindings.applyPreset("gamepadLeftHalf");
  assertEquals(bindings.glyphControl("jump", "gamepad"), "Gamepad.L1");
  assertEquals(bindings.glyphControl("jump", "keyboardMouse"), "KeyK", "other kinds stay");
  bindings.rebind("move", "KeyI", { part: "up" });
  assertStrictEquals(bindings.glyphControl("move", "keyboardMouse"), bindings.of("move")[0]);
  bindings.reset();
  assertEquals(bindings.glyphControl("jump", "gamepad"), "Gamepad.South");
});
