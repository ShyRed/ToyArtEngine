import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, type ToyArtError } from "@toyart/core";
import { defaultInputOptions, MENU_ACTIONS } from "./default_bindings.ts";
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

Deno.test("M05 defaults: pause and the six menu Actions with their Bindings (§8.1)", () => {
  assertEquals(defaultInputOptions.actions.pause, ["Escape", "Gamepad.Start", "Touch.Menu"]);
  assertEquals(defaultInputOptions.actions.menuConfirm, ["Enter", "Space", "Gamepad.South"]);
  assertEquals(defaultInputOptions.actions.menuBack, [
    "Escape",
    "Backspace",
    "Gamepad.East",
    "Gamepad.Start",
  ]);
  for (const direction of ["Up", "Down", "Left", "Right"] as const) {
    const bindings = defaultInputOptions.actions[`menu${direction}`];
    assertEquals(bindings.slice(2), [`Gamepad.DPad${direction}`, `Gamepad.LeftStick${direction}`]);
  }
});

Deno.test("M05 contexts: menu owns the menu Actions, gameplay everything else (§8.2)", () => {
  const { contexts } = resolveInputOptions({});
  assertEquals(contexts.map((c) => c.name), ["gameplay", "menu", "blocked", "editor"]);
  const [gameplay, menu, blocked] = contexts;
  assertEquals(menu.actions, [...MENU_ACTIONS]);
  assertEquals(menu.below, "block");
  assertEquals(blocked.actions, []);
  assertEquals(gameplay.actions, ["jump", "interact", "dash", "pause"]);
  assertEquals(gameplay.axes, ["move", "look", "zoom"]);
});

Deno.test("M05 contexts: a Game's pass context claims its Actions; over defaults to gameplay", () => {
  const { contexts } = resolveInputOptions({
    actions: { accept: ["Space"] } as never,
    contexts: { prompt: { actions: ["accept"] as never, below: "pass" } },
  });
  const prompt = contexts.find((c) => c.name === "prompt")!;
  assertEquals([prompt.actions, prompt.below, prompt.over], [["accept"], "pass", "gameplay"]);
  assert(!contexts[0].actions.includes("accept"));
});

Deno.test("TAE3011: every context problem is listed", () => {
  const error = thrown(() =>
    resolveInputOptions({
      contexts: {
        editor: {},
        gameplay: { actions: ["jump"] },
        hud: { actions: ["menuUp", "nope" as never], over: "missing" },
      },
    })
  );
  assertEquals(error.code, "TAE3011");
  assertEquals(error.problems.length, 5);
});

Deno.test("contexts.push returns an idempotent release; TAE3010 unknown; TAE3017 inside Ticks", () => {
  const t = createTestInput();
  const release = t.input.contexts.push("menu", { reason: "test" });
  assertEquals(t.input.contexts.stack, ["gameplay", "menu"]);
  assertEquals([t.input.contexts.isActive("gameplay"), t.input.contexts.isActive("menu")], [
    false,
    true,
  ]);
  release();
  release();
  assertEquals(t.input.contexts.stack, ["gameplay"]);
  assertEquals(t.input.contexts.version, 2);
  assertEquals(thrown(() => t.input.contexts.push("gameplay")).code, "TAE3010");
  assertEquals(t.inTick(() => thrown(() => t.input.contexts.push("menu")).code), "TAE3017");
});
