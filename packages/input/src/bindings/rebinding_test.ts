import { assert, assertEquals } from "@std/assert";
import { captureLogs, isToyArtError } from "@toyart/core";
import type { InputOptions } from "../default_bindings.ts";
import type { BindingConflict } from "./conflicts.ts";
import { createTestInput } from "../testing/fakes.ts";

/** Options with Game-defined names (the type maps are not augmented in these tests). */
function options(value: unknown): InputOptions {
  return value as InputOptions;
}

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    return isToyArtError(error) ? error.code : "other";
  }
  return "none";
}

Deno.test("rebind (exit 3, I7): KeyE on jump conflicts with interact; refuse changes nothing", () => {
  const { input } = createTestInput();
  const version = input.bindings.version;
  const result = input.bindings.rebind("jump", "KeyE");
  assertEquals(result, {
    applied: false,
    conflicts: [
      {
        kind: "binding",
        control: "KeyE",
        target: "interact",
        context: "gameplay",
        reservedBy: null,
      },
    ],
  });
  assertEquals(input.bindings.of("jump"), ["Space", "Gamepad.South", "Touch.ButtonA"]);
  assertEquals(input.bindings.of("interact")[0], "KeyE");
  assertEquals(input.bindings.version, version);
  assertEquals(input.bindings.conflicts("jump", "KeyE"), result.applied ? [] : result.conflicts);
});

Deno.test("rebind (§18.4): swap gives interact Space and jump E", () => {
  const { input } = createTestInput();
  let changes = 0;
  input.bindings.onChange(() => changes++);
  const result = input.bindings.rebind("jump", "KeyE", { onConflict: "swap" });
  assert(result.applied);
  assertEquals(result.resolved.length, 1);
  assertEquals(result.resolved[0].fallback, undefined);
  assertEquals(input.bindings.of("jump"), ["KeyE", "Gamepad.South", "Touch.ButtonA"]);
  assertEquals(input.bindings.of("interact"), ["Space", "Gamepad.West", "Touch.ButtonB"]);
  assertEquals(changes, 1);
  assertEquals(input.bindings.overrides(), {
    jump: ["KeyE", "Gamepad.South", "Touch.ButtonA"],
    interact: ["Space", "Gamepad.West", "Touch.ButtonB"],
  });
});

Deno.test("rebind: unbind removes the control from the other target", () => {
  const { input } = createTestInput();
  const result = input.bindings.rebind("jump", "KeyE", { onConflict: "unbind" });
  assert(result.applied);
  assertEquals(input.bindings.of("interact"), ["Gamepad.West", "Touch.ButtonB"]);
  assertEquals(input.bindings.of("jump")[0], "KeyE");
});

Deno.test("rebind: swap falls back to unbind across dimensions and without a previous Binding", () => {
  const { input } = createTestInput();
  // jump (button) takes KeyW from move's WASD composite: no swap across dimensions.
  const across = input.bindings.rebind("jump", "KeyW", { onConflict: "swap" });
  assert(across.applied);
  assertEquals(across.resolved.map((c) => [c.target, c.fallback]), [["move", "unbind"]]);
  assertEquals(input.bindings.of("move"), [
    "Arrows",
    "Gamepad.LeftStick",
    "Gamepad.DPad",
    "Touch.Stick",
  ]);
  // dash has no gamepad Binding to give away... set one target without a keyboard Binding.
  input.bindings.set("dash", ["Gamepad.R1"]);
  const none = input.bindings.rebind("dash", "KeyE", { onConflict: "swap" });
  assert(none.applied);
  assertEquals(none.resolved[0].fallback, "unbind");
  assertEquals(input.bindings.of("interact"), ["Gamepad.West", "Touch.ButtonB"]);
});

Deno.test("rebind: part replaces one key of a composite; swap moves the old key to the same part", () => {
  const { input } = createTestInput(options({
    axes: {
      steer: {
        dimension: "2d",
        bindings: [{ composite: "2d", up: "KeyI", down: "KeyK", left: "KeyJ", right: "KeyL" }],
      },
    },
  }));
  const refused = input.bindings.rebind("move", "KeyI", { part: "up" });
  assertEquals(refused.applied, false);
  const result = input.bindings.rebind("move", "KeyI", { part: "up", onConflict: "swap" });
  assert(result.applied);
  assertEquals(input.bindings.of("move")[0], {
    composite: "2d",
    up: "KeyI",
    down: "KeyS",
    left: "KeyA",
    right: "KeyD",
  });
  assertEquals(input.bindings.of("steer" as never)[0], {
    composite: "2d",
    up: "KeyW",
    down: "KeyK",
    left: "KeyJ",
    right: "KeyL",
  });
  const zoom = input.bindings.rebind("zoom", "KeyO", { part: "negative" });
  assert(zoom.applied);
  assertEquals(input.bindings.of("zoom")[1], {
    composite: "1d",
    negative: "KeyO",
    positive: "Equal",
  });
});

Deno.test("rebind: TAE3016 for impossible parts and wrong dimensions, TAE3002 for unknown controls", () => {
  const { input } = createTestInput();
  assertEquals(codeOf(() => input.bindings.rebind("jump", "KeyK", { part: "up" })), "TAE3016");
  assertEquals(
    codeOf(() => input.bindings.rebind("move", "Gamepad.South", { part: "up" })),
    "TAE3016",
    "a non-key control with part",
  );
  assertEquals(codeOf(() => input.bindings.rebind("look", "KeyK", { part: "up" })), "TAE3016");
  assertEquals(codeOf(() => input.bindings.rebind("move", "KeyK")), "TAE3016");
  assertEquals(codeOf(() => input.bindings.rebind("jump", "WASD")), "TAE3016");
  assertEquals(codeOf(() => input.bindings.rebind("jump", "KeyZZ" as never)), "TAE3002");
  assertEquals(codeOf(() => input.bindings.rebind("jumpp" as never, "KeyK")), "TAE3001");
});

Deno.test("rebind: a pass context sitting above is in the conflict scope; a block context is not", () => {
  const { input } = createTestInput(options({
    actions: { accept: ["KeyF", "Gamepad.South"] },
    contexts: { prompt: { actions: ["accept"], below: "pass" } },
  }));
  const fromGameplay = input.bindings.conflicts("jump", "KeyF");
  assertEquals(fromGameplay, [
    {
      kind: "binding",
      control: "KeyF",
      target: "accept" as never,
      context: "prompt",
      reservedBy: null,
    },
  ]);
  const fromPrompt = input.bindings.conflicts("accept" as never, "Space");
  assertEquals(fromPrompt.map((c) => [c.target, c.context]), [["jump", "gameplay"]]);
  // The default prompt Binding Gamepad.South already shares jump's control: reported as a conflict.
  assertEquals(input.bindings.allConflicts().map((c) => [c.target, c.control]), [
    ["jump", "Gamepad.South"],
    ["accept", "Gamepad.South"],
  ] as unknown[]);
  // Escape is pause in gameplay and menuBack in menu by design.
  assertEquals(input.bindings.conflicts("pause", "Enter"), []);
  assertEquals(input.bindings.conflicts("menuBack", "Space"), [
    {
      kind: "binding",
      control: "Space",
      target: "menuConfirm",
      context: "menu",
      reservedBy: null,
    },
  ]);
});

Deno.test("rebind: reserved controls conflict and are never resolved", () => {
  const { input } = createTestInput();
  const release = input.bindings.reserve("F3", "debugOverlay");
  const reserved: BindingConflict = {
    kind: "reserved",
    control: "F3",
    target: null,
    context: "gameplay",
    reservedBy: "debugOverlay",
  };
  assertEquals(input.bindings.rebind("jump", "F3"), { applied: false, conflicts: [reserved] });
  assertEquals(input.bindings.rebind("jump", "F3", { onConflict: "swap" }).applied, false);
  assertEquals(input.bindings.rebind("jump", "F3", { onConflict: "unbind" }).applied, false);
  release();
  assert(input.bindings.rebind("jump", "F3").applied);
});

Deno.test("menu safeguard: rebind refuses to strip menuConfirm of its last Binding on a device kind", () => {
  const { input } = createTestInput();
  input.bindings.set("menuConfirm", ["Enter", "Gamepad.South"]);
  const keyboard = input.bindings.rebind("menuBack", "Enter", { onConflict: "unbind" });
  assertEquals(keyboard, {
    applied: false,
    conflicts: [
      {
        kind: "reserved",
        control: "Enter",
        target: "menuConfirm",
        context: "menu",
        reservedBy: "menu",
      },
    ],
  });
  const gamepad = input.bindings.rebind("menuBack", "Gamepad.South", { onConflict: "unbind" });
  assertEquals(gamepad.applied ? null : gamepad.conflicts[0].control, "Gamepad.South");
  assertEquals(input.bindings.of("menuConfirm"), ["Enter", "Gamepad.South"], "nothing changed");
  // A swap that hands menuConfirm menuBack's old gamepad Binding keeps the safeguard.
  const swapped = input.bindings.rebind("menuBack", "Gamepad.South", { onConflict: "swap" });
  assert(swapped.applied);
  assertEquals(input.bindings.of("menuConfirm"), ["Enter", "Gamepad.East"]);
});

Deno.test("menu safeguard: set, reset and applyPreset throw TAE3016 before changing anything", () => {
  const { input } = createTestInput(options({
    presets: { broken: { doc: "Drops the pad", device: "gamepad", bindings: { menuBack: [] } } },
  }));
  assertEquals(codeOf(() => input.bindings.set("menuConfirm", ["Enter"])), "TAE3016");
  assertEquals(codeOf(() => input.bindings.set("menuUp", [])), "TAE3016");
  assertEquals(codeOf(() => input.bindings.set("menuDown", ["Gamepad.DPadDown"])), "TAE3016");
  assertEquals(codeOf(() => input.bindings.applyPreset("broken")), "TAE3016");
  assertEquals(input.bindings.of("menuBack"), [
    "Escape",
    "Backspace",
    "Gamepad.East",
    "Gamepad.Start",
  ]);
  assertEquals(input.bindings.preset, "default");
  // A touch Binding added by set() cannot be dropped again by reset (the device kind had one).
  input.bindings.set("menuConfirm", ["Enter", "Space", "Gamepad.South", "Touch.ButtonA"]);
  assertEquals(codeOf(() => input.bindings.reset("menuConfirm")), "TAE3016");
  assertEquals(
    codeOf(() => input.bindings.set("jump", [])),
    "none",
    "other targets may be unbound",
  );
});

Deno.test("set: TAE3002 unknown control, TAE3003 wrong dimension; no conflict check", () => {
  const { input } = createTestInput();
  assertEquals(codeOf(() => input.bindings.set("jump", ["KeyZZ" as never])), "TAE3002");
  assertEquals(codeOf(() => input.bindings.set("jump", ["WASD"])), "TAE3003");
  assertEquals(codeOf(() => input.bindings.set("move", ["KeyK"])), "TAE3003");
  input.bindings.set("jump", ["KeyE"]);
  assertEquals(input.bindings.of("jump"), ["KeyE"]);
  assertEquals(input.bindings.allConflicts().map((c) => c.target), ["jump", "interact"]);
});

Deno.test("load: every problem skips its target with a warning; conflicts log TAE3018 once", () => {
  const logs = captureLogs();
  try {
    const { input } = createTestInput();
    input.bindings.load({
      jump: ["KeyE"],
      jumpp: ["KeyK"],
      dash: ["Gamepad.Souht"],
      move: ["KeyK"],
      menuBack: ["Escape"],
      interact: ["KeyR", "Gamepad.West"],
    });
    const warnings = logs.records.filter((r) => r.category === "input" && r.level === "warn");
    assertEquals(warnings.map((r) => r.code), ["TAE3015", "TAE3012", "TAE3003", "TAE3016"]);
    assertEquals(input.bindings.of("jump"), ["KeyE"]);
    assertEquals(input.bindings.of("interact"), ["KeyR", "Gamepad.West"]);
    assertEquals(input.bindings.of("dash"), input.bindings.defaults("dash"));
    assertEquals(input.bindings.of("move"), input.bindings.defaults("move"));
    assertEquals(input.bindings.of("menuBack"), input.bindings.defaults("menuBack"));
    assertEquals(input.bindings.allConflicts(), []);
    input.bindings.load({ jump: ["KeyE"] });
    const conflicts = logs.records.filter((r) => r.code === "TAE3018");
    assertEquals(conflicts.length, 1, "one warning per conflict, not per target");
    assert(conflicts[0].message.includes("KeyE"));
    assertEquals(input.bindings.allConflicts().map((c) => c.target), ["jump", "interact"]);
  } finally {
    logs.dispose();
  }
});

Deno.test("overrides and load round-trip as canonical strings; reset restores the defaults", () => {
  const first = createTestInput().input;
  first.bindings.rebind("jump", "KeyK");
  first.bindings.rebind("move", "KeyI", { part: "up" });
  const stored = JSON.parse(JSON.stringify(first.bindings.overrides()));
  assertEquals(stored.move[0], "2d:KeyI/KeyS/KeyA/KeyD");
  const second = createTestInput().input;
  second.bindings.load(stored);
  assertEquals(second.bindings.of("jump")[0], "KeyK");
  assertEquals(second.bindings.overrides(), stored);
  second.bindings.reset("jump");
  assertEquals(second.bindings.of("jump"), second.bindings.defaults("jump"));
  second.bindings.reset();
  assertEquals(second.bindings.overrides(), {});
  assert(Object.isFrozen(second.bindings.of("jump")));
  assertEquals(second.bindings.of("jump"), second.bindings.of("jump"));
});

Deno.test("rebind (A11Y-01): every default target rebinds on keyboard and on gamepad", () => {
  const actions = [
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
  ] as const;
  for (const action of actions) {
    const { input } = createTestInput();
    const keyboard = input.bindings.rebind(action, "KeyM");
    const gamepad = input.bindings.rebind(action, "Gamepad.North");
    assert(keyboard.applied && gamepad.applied, action);
    assertEquals(input.bindings.glyphControl(action, "keyboardMouse"), "KeyM");
    assertEquals(input.bindings.glyphControl(action, "gamepad"), "Gamepad.North");
  }
  const { input } = createTestInput();
  assert(input.bindings.rebind("move", "KeyI", { part: "up" }).applied);
  assert(input.bindings.rebind("move", "Gamepad.RightStick", { onConflict: "swap" }).applied);
  assertEquals(input.bindings.of("look")[1], "Gamepad.LeftStick");
  const look = input.bindings.rebind("look", {
    composite: "2d",
    up: "KeyU",
    down: "KeyJ",
    left: "KeyH",
    right: "KeyK",
  });
  assert(look.applied);
  assert(input.bindings.rebind("zoom", "KeyO", { part: "negative" }).applied);
});

Deno.test("menu safeguard: a mouse button does not count as keeping keyboard access to a menu", () => {
  const { input } = createTestInput();
  assertEquals(
    codeOf(() => input.bindings.set("menuBack", ["Mouse.Right", "Gamepad.East"])),
    "TAE3016",
  );
  assertEquals(
    codeOf(() => input.bindings.set("menuConfirm", ["Mouse.Left", "Gamepad.South"])),
    "TAE3016",
  );
  assertEquals(
    codeOf(() => input.bindings.set("menuBack", ["Escape", "Mouse.Right", "Gamepad.East"])),
    "none",
    "a key keeps it",
  );
});

Deno.test("rebind errors quote composites in the canonical notation the API takes", () => {
  const { input } = createTestInput();
  try {
    input.bindings.rebind("jump", {
      composite: "2d",
      up: "KeyI",
      down: "KeyK",
      left: "KeyJ",
      right: "KeyL",
    });
    throw new Error("expected TAE3016");
  } catch (error) {
    assert(isToyArtError(error) && error.code === "TAE3016", String(error));
    assert(error.message.includes('"2d:KeyI/KeyK/KeyJ/KeyL"'), error.message);
  }
});
