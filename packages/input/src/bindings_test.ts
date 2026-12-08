import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, type ToyArtError } from "@toyart/core";
import { type Binding, bindingDimension, KEY_CODES, parseBinding } from "./bindings.ts";
import { defaultInputOptions, EDITOR_ACTIONS } from "./default_bindings.ts";
import { resolveInputOptions } from "./resolve_input_options.ts";

function thrown(fn: () => unknown): ToyArtError {
  const error = assertThrows(fn);
  assert(isToyArtError(error), String(error));
  return error;
}

Deno.test("bindingDimension: keys, mouse buttons, gamepad buttons, triggers and touch buttons are buttons", () => {
  const buttons: Binding[] = [
    "KeyW",
    "Digit0",
    "F12",
    "Space",
    "ShiftLeft",
    "Backquote",
    "Mouse.Left",
    "Mouse.Right",
    "Mouse.Middle",
    "Gamepad.South",
    "Gamepad.East",
    "Gamepad.West",
    "Gamepad.North",
    "Gamepad.L1",
    "Gamepad.R1",
    "Gamepad.L2",
    "Gamepad.R2",
    "Gamepad.Select",
    "Gamepad.Start",
    "Gamepad.LeftStickPress",
    "Gamepad.RightStickPress",
    "Touch.ButtonA",
    "Touch.ButtonB",
  ];
  for (const binding of buttons) {
    assertEquals(bindingDimension(binding), "button", binding as string);
  }
  for (const key of KEY_CODES) assertEquals(bindingDimension(key), "button", key);
});

Deno.test("bindingDimension: 2d and 1d Bindings", () => {
  const twoD: Binding[] = [
    "WASD",
    "Arrows",
    "Gamepad.LeftStick",
    "Gamepad.RightStick",
    "Gamepad.DPad",
    "Mouse.Delta",
    "Touch.Stick",
    "Touch.Drag",
    { composite: "2d", up: "KeyI", down: "KeyK", left: "KeyJ", right: "KeyL" },
  ];
  for (const binding of twoD) {
    assertEquals(bindingDimension(binding), "2d", JSON.stringify(binding));
  }
  const oneD: Binding[] = [
    "Mouse.Wheel",
    "Touch.Pinch",
    { composite: "1d", negative: "Minus", positive: "Equal" },
  ];
  for (const binding of oneD) {
    assertEquals(bindingDimension(binding), "1d", JSON.stringify(binding));
  }
});

Deno.test("KEY_CODES lists the whole KeyCode union once", () => {
  // M01: letters, digits, F-keys and 18 named keys; M05 §8.6: 16 punctuation and editing keys,
  // Numpad0..9 and 6 numpad operators.
  assertEquals(KEY_CODES.length, 26 + 10 + 12 + 18 + 16 + 10 + 6);
  assertEquals(new Set(KEY_CODES).size, KEY_CODES.length);
});

Deno.test("parseBinding returns valid strings and fresh composite objects", () => {
  assertEquals(parseBinding("KeyE"), "KeyE");
  assertEquals(parseBinding("Gamepad.DPad"), "Gamepad.DPad");
  const raw = { composite: "1d", negative: "KeyQ", positive: "KeyE" };
  const parsed = parseBinding(raw);
  assertEquals<unknown>(parsed, raw);
  assert(parsed !== raw);
  assertEquals(
    parseBinding(
      JSON.parse('{"composite":"2d","up":"KeyW","down":"KeyS","left":"KeyA","right":"KeyD"}'),
    ),
    { composite: "2d", up: "KeyW", down: "KeyS", left: "KeyA", right: "KeyD" },
  );
});

Deno.test("parseBinding: unknown strings throw TAE3002 with did-you-mean", () => {
  const error = thrown(() => parseBinding("Gamepad.Suoth"));
  assertEquals(error.code, "TAE3002");
  assert(error.message.includes('Did you mean "Gamepad.South"?'), error.message);
  assertEquals(thrown(() => parseBinding("keyw")).code, "TAE3002");
  assert(thrown(() => parseBinding("keyw")).message.includes('"KeyW"'));
  assertEquals(thrown(() => bindingDimension("Mouse.Wheeel" as Binding)).code, "TAE3002");
});

Deno.test("parseBinding: malformed values throw TAE3002", () => {
  const bad: unknown[] = [
    undefined,
    null,
    42,
    true,
    ["KeyW"],
    {},
    { composite: "3d", up: "KeyW" },
    { composite: "2d", up: "KeyW", down: "KeyS", left: "KeyA" },
    { composite: "2d", up: "KeyW", down: "KeyS", left: "KeyA", right: "KeyD", extra: 1 },
    { composite: "1d", negative: "Minus", positive: "Gamepad.South" },
    { composite: "1d", negative: "Minus" },
  ];
  for (const value of bad) {
    assertEquals(thrown(() => parseBinding(value)).code, "TAE3002", JSON.stringify(value));
  }
});

Deno.test("defaultInputOptions: every default Binding has the dimension of its name", () => {
  for (const [name, bindings] of Object.entries(defaultInputOptions.actions)) {
    for (const binding of bindings) assertEquals(bindingDimension(binding), "button", name);
  }
  for (const [name, axis] of Object.entries(defaultInputOptions.axes)) {
    for (const binding of axis.bindings) {
      assertEquals(bindingDimension(binding), axis.dimension, name);
    }
  }
  const resolved = resolveInputOptions({});
  assertEquals(resolved.actions.map((a) => a.name), [
    "jump",
    "interact",
    "dash",
    "pause",
    "menuUp",
    "menuDown",
    "menuLeft",
    "menuRight",
    "menuConfirm",
    "menuBack",
    ...EDITOR_ACTIONS,
  ]);
  assertEquals(resolved.axes.map((a) => [a.name, a.dimension]), [
    ["move", "2d"],
    ["look", "2d"],
    ["zoom", "1d"],
  ]);
  assertEquals(resolved.deadzone, 0.15);
  assertEquals(resolved.touchControls, "auto");
  assertEquals(resolved.pointerLock, "off");
  assertEquals([resolved.tapSeconds, resolved.doubleTapSeconds], [0.2, 0.3]);
});

Deno.test("options merge over the defaults per name; [] unbinds; new names are appended", () => {
  const resolved = resolveInputOptions({
    actions: { jump: [] } as never,
    axes: { zoom: { dimension: "1d", bindings: ["Mouse.Wheel"] } },
    deadzone: 0.25,
    touchControls: "on",
    pointerLock: "onClick",
  });
  assertEquals(resolved.actions.slice(0, 4), [
    { name: "jump", bindings: [] },
    { name: "interact", bindings: ["KeyE", "Gamepad.West", "Touch.ButtonB"] },
    { name: "dash", bindings: ["ShiftLeft", "ShiftRight", "Gamepad.R1"] },
    { name: "pause", bindings: ["Escape", "Gamepad.Start", "Touch.Menu"] },
  ]);
  assertEquals(resolved.axes[2], { name: "zoom", dimension: "1d", bindings: ["Mouse.Wheel"] });
  assertEquals(resolved.deadzone, 0.25);
  assertEquals(resolved.touchControls, "on");
  assertEquals(resolved.pointerLock, "onClick");

  const withCrouch = resolveInputOptions({
    actions: { crouch: ["KeyC", "Gamepad.East"] } as never,
  });
  assertEquals(withCrouch.actions.map((a) => a.name).at(-1), "crouch");
  assertEquals(withCrouch.actions.length, 11 + EDITOR_ACTIONS.length);
});

Deno.test("TAE3003: a non-button Binding on an Action, a button or 1d Binding on a 2D Axis", () => {
  const onAction = thrown(() => resolveInputOptions({ actions: { jump: ["WASD"] } }));
  assertEquals(onAction.code, "TAE3003");
  assertEquals(onAction.problems.map((p) => p.path), ["input.actions.jump[0]"]);

  const onAxis = thrown(() =>
    resolveInputOptions({
      axes: { move: { dimension: "2d", bindings: ["Space", "Mouse.Wheel"] as never } },
    })
  );
  assertEquals(onAxis.code, "TAE3003");
  assertEquals(onAxis.problems.map((p) => p.path), [
    "input.axes.move.bindings[0]",
    "input.axes.move.bindings[1]",
  ]);
  assert(onAxis.message.includes('"move"'), onAxis.message);

  const wrongDimension = thrown(() =>
    resolveInputOptions({ axes: { zoom: { dimension: "2d", bindings: ["WASD"] } as never } })
  );
  assertEquals(wrongDimension.code, "TAE3003");
  assertEquals(wrongDimension.problems[0].path, "input.axes.zoom.dimension");
});

Deno.test("options validation lists every problem; the first decides the code", () => {
  const error = thrown(() =>
    resolveInputOptions({
      actions: { jump: ["Spcae", "WASD"] as never },
      deadzone: 2,
      touchControls: "sometimes" as never,
    })
  );
  assertEquals(error.code, "TAE3002");
  assertEquals(error.problems.map((p) => p.path), [
    "input.actions.jump[0]",
    "input.actions.jump[1]",
    "input.deadzone",
    "input.touchControls",
  ]);
  assert(error.message.includes("Problems:"), error.message);
  assert(error.problems[0].message.includes('"Space"'), error.problems[0].message);
});

Deno.test("TAE3005: malformed option values", () => {
  const cases: [unknown, string][] = [
    [{ deadzone: -0.1 }, "input.deadzone"],
    [{ deadzone: 1 }, "input.deadzone"],
    [{ deadzone: Number.NaN }, "input.deadzone"],
    [{ pointerLock: "always" }, "input.pointerLock"],
    [{ touchControls: true }, "input.touchControls"],
    [{ actions: { jump: "Space" } }, "input.actions.jump"],
    [{ actions: [] }, "input.actions"],
    [{ axes: { move: ["WASD"] } }, "input.axes.move"],
  ];
  for (const [options, path] of cases) {
    const error = thrown(() => resolveInputOptions(options as never));
    assertEquals(error.code, "TAE3005", path);
    assertEquals(error.problems[0].path, path);
  }
});
