import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { bindingDevice, parseBindingString } from "../bindings.ts";
import type { InputOptions } from "../default_bindings.ts";
import { resolveInputOptions } from "../resolve_input_options.ts";
import { createTestInput } from "../testing/fakes.ts";
import { BINDING_PRESETS, presetBindings } from "./binding_presets.ts";
import { MENU_SAFEGUARD_TARGETS } from "./menu_safeguard.ts";

const PRESETS = Object.keys(BINDING_PRESETS) as (keyof typeof BINDING_PRESETS)[];
/** Controls on the right half of a gamepad (face buttons, R1, R2, the right stick). */
const RIGHT_HALF = [
  "Gamepad.South",
  "Gamepad.East",
  "Gamepad.West",
  "Gamepad.North",
  "Gamepad.R1",
  "Gamepad.R2",
  "Gamepad.RightStick",
  "Gamepad.RightStickPress",
];

Deno.test("presets (A11Y-01): no shipped preset creates a conflict in the §8.4 scope", () => {
  for (const name of PRESETS) {
    const { input } = createTestInput();
    input.bindings.applyPreset(name);
    assertEquals(input.bindings.allConflicts(), [], name);
    assertEquals(input.bindings.preset, name);
  }
});

Deno.test("presets (A11Y-01): every preset keeps the menu safeguard on every device kind", () => {
  for (const name of PRESETS) {
    const { input } = createTestInput();
    input.bindings.applyPreset(name);
    for (const target of MENU_SAFEGUARD_TARGETS) {
      const list = input.bindings.of(target as never);
      assert(list.some((b) => bindingDevice(b) === "keyboardMouse"), `${name}: ${target} keyboard`);
      assert(list.some((b) => bindingDevice(b) === "gamepad"), `${name}: ${target} gamepad`);
    }
  }
});

Deno.test("presets: gamepadLeftHalf binds no right-half control and still covers every menu need", () => {
  const { input } = createTestInput();
  input.bindings.applyPreset("gamepadLeftHalf");
  for (const target of input.bindings.targets) {
    for (const binding of input.bindings.of(target)) {
      if (bindingDevice(binding) !== "gamepad") continue;
      assert(!RIGHT_HALF.includes(binding as string), `${target} uses ${String(binding)}`);
    }
  }
  assertEquals(input.bindings.glyphControl("menuConfirm", "gamepad"), "Gamepad.L1");
  assertEquals(input.bindings.of("menuBack").filter((b) => bindingDevice(b) === "gamepad"), [
    "Gamepad.L2",
    "Gamepad.Select",
  ]);
  assertEquals(input.bindings.glyphControl("menuUp", "gamepad"), "Gamepad.DPadUp");
});

Deno.test("presets: other device kinds stay; keyboard presets keep mouse look and the wheel", () => {
  const { input } = createTestInput();
  input.bindings.applyPreset("keyboardRightHand");
  assertEquals(input.bindings.of("jump"), ["Gamepad.South", "Touch.ButtonA", "ShiftRight"]);
  assertEquals(input.bindings.of("dash"), ["Gamepad.R1", "ControlRight"]);
  assertEquals(input.bindings.of("look"), [
    "Mouse.Delta",
    "Gamepad.RightStick",
    "Touch.Drag",
    parseBindingString("2d:KeyI/KeyK/KeyJ/KeyL"),
  ]);
  assertEquals(input.bindings.of("zoom")[0], "Mouse.Wheel");
  assertEquals(input.bindings.of("menuConfirm"), input.bindings.defaults("menuConfirm"));
  assertEquals(presetBindings(["Mouse.Left", "KeyE"], "keyboardMouse", ["Mouse.Right"]), [
    "Mouse.Right",
  ]);
});

Deno.test('presets: "default" equals reset(); TAE3014 lists the names', () => {
  const { input } = createTestInput();
  input.bindings.applyPreset("keyboardLeftHand");
  input.bindings.applyPreset("default");
  assertEquals(input.bindings.overrides(), {});
  assertEquals(input.bindings.preset, "default");
  const error = assertThrows(() => input.bindings.applyPreset("leftHand"));
  assert(isToyArtError(error));
  assertEquals(error.code, "TAE3014");
  assert(error.why.includes("keyboardLeftHand"));
});

Deno.test("presets: Game presets merge over the engine's and are validated (TAE3005)", () => {
  const resolved = resolveInputOptions({
    presets: {
      southpaw: { doc: "Pad, mirrored", device: "gamepad", bindings: { jump: ["Gamepad.East"] } },
    },
  });
  assertEquals(Object.keys(resolved.presets).sort(), [
    "gamepadLeftHalf",
    "keyboardLeftHand",
    "keyboardRightHand",
    "southpaw",
  ]);
  const error = assertThrows(() =>
    resolveInputOptions({
      presets: {
        bad: {
          doc: "Wrong",
          device: "gamepad",
          bindings: { jump: ["KeyK", "Gamepad.Souht"], nope: ["Gamepad.East"] },
        },
        shape: { device: "pad" },
      },
    } as unknown as InputOptions)
  );
  assert(isToyArtError(error));
  assertEquals(error.code, "TAE3005");
  assertEquals(error.problems.map((p) => p.path), [
    "input.presets.bad.bindings.jump",
    "input.presets.bad.bindings.jump",
    "input.presets.bad.bindings.nope",
    "input.presets.shape",
  ]);
});

Deno.test("presets: load() remembers options.preset, defaults to 'default' and rejects unknown names", () => {
  const { input } = createTestInput();
  input.bindings.applyPreset("keyboardLeftHand");
  const overrides = input.bindings.overrides();
  input.bindings.load({});
  assertEquals(input.bindings.preset, "default");
  input.bindings.load(overrides, { preset: "keyboardLeftHand" });
  assertEquals(input.bindings.preset, "keyboardLeftHand");
  assertEquals(input.bindings.overrides(), overrides);
  const error = assertThrows(() => input.bindings.load({}, { preset: "oneHand" }));
  assert(isToyArtError(error) && error.code === "TAE3014");
});
