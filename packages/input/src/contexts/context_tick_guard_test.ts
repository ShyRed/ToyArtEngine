import { assertEquals } from "@std/assert";
import { isToyArtError, type Phase } from "@toyart/core";
import { createTestInput } from "../testing/fakes.ts";

const TICK_PHASES: readonly Phase[] = ["preTick", "tick", "postTick"];
const FRAME_PHASES: readonly (Phase | null)[] = ["input", "postRender", null];

/** Every routing change, as a function of a fresh test input (TAE3017 inside Ticks). */
function operations(t: ReturnType<typeof createTestInput>): Record<string, () => unknown> {
  const { input } = t;
  return {
    push: () => input.contexts.push("menu"),
    releaseAll: () => input.releaseAll(),
    set: () => input.bindings.set("jump", ["KeyJ"]),
    rebind: () => input.bindings.rebind("jump", "KeyJ"),
    reset: () => input.bindings.reset(),
    applyPreset: () => input.bindings.applyPreset("keyboardLeftHand"),
    load: () => input.bindings.load({}),
    reserve: () => input.bindings.reserve("F3", "debugOverlay"),
    captureNext: () => input.captureNext(),
  };
}

function codeOf(fn: () => unknown): string {
  try {
    const result = fn();
    if (result instanceof Promise) result.catch(() => {});
    return "none";
  } catch (error) {
    return isToyArtError(error) ? error.code : "other";
  }
}

Deno.test("tick guard: every routing change throws TAE3017 inside preTick, tick and postTick", () => {
  for (const phase of TICK_PHASES) {
    const t = createTestInput();
    for (const [name, operation] of Object.entries(operations(t))) {
      t.world.phase = phase;
      assertEquals(codeOf(operation), "TAE3017", `${name} in ${phase}`);
    }
    t.world.phase = null;
    assertEquals(t.input.contexts.stack, ["gameplay"], "nothing changed");
    assertEquals(t.input.bindings.of("jump")[0], "Space");
  }
});

Deno.test("tick guard: context releases and reserve releases are refused inside Ticks too", () => {
  const t = createTestInput();
  const release = t.input.contexts.push("menu");
  const unreserve = t.input.bindings.reserve("F3", "debugOverlay");
  t.world.phase = "tick";
  assertEquals(codeOf(release), "TAE3017");
  assertEquals(codeOf(unreserve), "TAE3017");
  t.world.phase = "input";
  release();
  unreserve();
  assertEquals(t.input.contexts.stack, ["gameplay"]);
  assertEquals(t.input.bindings.reserved.size, 0);
});

Deno.test("tick guard: frame phases and code outside phases may change routing", () => {
  for (const phase of FRAME_PHASES) {
    const t = createTestInput();
    t.world.phase = phase;
    for (const [name, operation] of Object.entries(operations(t))) {
      if (name === "captureNext") continue; // pushes blocked and waits; covered in capture_test.ts
      assertEquals(codeOf(operation), "none", `${name} in ${phase}`);
    }
  }
});

Deno.test("tick guard: reads work in every phase", () => {
  const t = createTestInput();
  t.world.phase = "tick";
  assertEquals(t.input.bindings.of("jump")[0], "Space");
  assertEquals(t.input.bindings.glyphControl("jump", "gamepad"), "Gamepad.South");
  assertEquals(t.input.bindings.conflicts("jump", "KeyE").length, 1);
  assertEquals(t.input.bindings.allConflicts(), []);
  assertEquals(t.input.bindings.overrides(), {});
  assertEquals(t.input.contexts.isActive("gameplay"), true);
});
