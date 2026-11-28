import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, type ToyArtError } from "@toyart/core";
import { defaultInputOptions } from "./default_bindings.ts";
import { resolveInputOptions } from "./resolve_input_options.ts";
import { createTestInput, FakeGamepad } from "./testing/fakes.ts";
import { attachGamepads } from "./devices/gamepad.ts";

function thrown(fn: () => unknown): ToyArtError {
  const error = assertThrows(fn);
  assert(isToyArtError(error), String(error));
  return error;
}

Deno.test("dash is a default Action: ShiftLeft, ShiftRight and Gamepad.R1", () => {
  assertEquals(defaultInputOptions.actions.dash, ["ShiftLeft", "ShiftRight", "Gamepad.R1"]);
  const resolved = resolveInputOptions({});
  assertEquals(resolved.actions.find((a) => a.name === "dash")?.bindings, [
    "ShiftLeft",
    "ShiftRight",
    "Gamepad.R1",
  ]);
});

Deno.test("dash: each default Binding presses the Action", () => {
  for (const key of ["ShiftLeft", "ShiftRight"]) {
    const t = createTestInput();
    t.input.setButton(key, true);
    t.frame(1, () => assert(t.input.pressed("dash"), key));
  }
  const t = createTestInput();
  const pad = new FakeGamepad();
  attachGamepads(t.input, () => [pad], { deadzone: 0.15 });
  pad.set(5, true); // standard mapping index 5 = R1
  t.frame(1, () => assert(t.input.pressed("dash"), "Gamepad.R1"));
});

Deno.test("dash can be rebound or unbound like any default", () => {
  const rebound = resolveInputOptions({ actions: { dash: ["KeyQ"] } });
  assertEquals(rebound.actions.find((a) => a.name === "dash")?.bindings, ["KeyQ"]);
  const unbound = resolveInputOptions({ actions: { dash: [] } });
  assertEquals(unbound.actions.find((a) => a.name === "dash")?.bindings, []);
});

Deno.test("tapSeconds and doubleTapSeconds: defaults 0.2 and 0.3, accepted in 0.01..2", () => {
  const defaults = resolveInputOptions({});
  assertEquals([defaults.tapSeconds, defaults.doubleTapSeconds], [0.2, 0.3]);
  const edges = resolveInputOptions({ tapSeconds: 0.01, doubleTapSeconds: 2 });
  assertEquals([edges.tapSeconds, edges.doubleTapSeconds], [0.01, 2]);
});

Deno.test("TAE3005: tapSeconds / doubleTapSeconds outside 0.01..2, NaN or not a number (all listed)", () => {
  const cases: [unknown, string][] = [
    [{ tapSeconds: 0.005 }, "input.tapSeconds"],
    [{ tapSeconds: 2.5 }, "input.tapSeconds"],
    [{ tapSeconds: Number.NaN }, "input.tapSeconds"],
    [{ doubleTapSeconds: "0.3" }, "input.doubleTapSeconds"],
    [{ doubleTapSeconds: 0 }, "input.doubleTapSeconds"],
  ];
  for (const [options, path] of cases) {
    const error = thrown(() => resolveInputOptions(options as never));
    assertEquals(error.code, "TAE3005", path);
    assertEquals(error.problems.map((p) => p.path), [path]);
  }
  const both = thrown(() => resolveInputOptions({ tapSeconds: 3, doubleTapSeconds: -1 }));
  assertEquals(both.problems.map((p) => p.path), ["input.tapSeconds", "input.doubleTapSeconds"]);
});
