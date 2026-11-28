import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { captureLogs, isToyArtError } from "@toyart/core";
import { dioramaPreset } from "../presets/diorama.ts";
import type { StylePreset } from "../style_preset.ts";
import { createStyleRegistry } from "../style_registry.ts";
import { createStyleState, type StyleStateInternal } from "../style_state.ts";
import { styleChannel } from "../vector/style_layout.ts";
import { MAX_ACTIVE_LAYERS } from "./style_stack.ts";

/** The Tick time style.evaluate reads (60 Hz). */
const CLOCK = { fixedDelta: 1 / 60 };
const key = styleChannel("lighting.key.intensity");
const grain = styleChannel("post.grain");

function tick(state: StyleStateInternal, ticks = 1): void {
  for (let i = 0; i < ticks; i++) state.evaluate(CLOCK, [], []);
}

function code(fn: () => unknown, expected: `TAE${number}`) {
  const error = assertThrows(fn);
  assert(isToyArtError(error, expected), String(error));
  return error;
}

function orthoRegistry() {
  const registry = createStyleRegistry();
  const ortho = { ...structuredClone(dioramaPreset), id: "ortho" } as StylePreset;
  ortho.camera.projection = "nearOrtho";
  registry.registerPreset(ortho);
  registry.registerLayer("orthoLayer", { camera: { projection: "nearOrtho" } });
  return registry;
}

Deno.test("layers apply in (priority, creation) order: later and higher draw on top", () => {
  const state = createStyleState("diorama", [], createStyleRegistry());
  state.push({ lighting: { key: { intensity: 5 } } }, { id: "high", priority: 300 });
  state.push({ lighting: { key: { intensity: 3 } } }, { id: "low", priority: 150 });
  state.push({ lighting: { key: { intensity: 4 } } }, { id: "mid-a" });
  state.push({ lighting: { key: { intensity: 9 } } }, { id: "mid-b" });
  tick(state);
  assertEquals(state.layers().map((layer) => layer.id), ["low", "mid-a", "mid-b", "high"]);
  assertEquals(state.vector[key], 5);
});

Deno.test("a layer lerps by its weight, with the stack below it as the start", () => {
  const state = createStyleState("diorama", [], createStyleRegistry());
  state.push({ lighting: { key: { intensity: 3.2 } }, post: { grain: 0 } }, { weight: 0.5 });
  const top = state.push({ lighting: { key: { intensity: 0.2 } } }, { weight: 0.25 });
  tick(state);
  // 2.2 -> 2.7 (first layer at 0.5) -> 2.7 + (0.2 - 2.7) * 0.25.
  assertAlmostEquals(state.vector[key], 2.075, 1e-12);
  assertAlmostEquals(state.vector[grain], dioramaPreset.post.grain / 2, 1e-12);
  top.release();
  tick(state);
  assertAlmostEquals(state.vector[key], 2.7, 1e-12);
});

Deno.test("blendIn and blendOut fade by Ticks and emit layerIn / layerOut", () => {
  const state = createStyleState("diorama", [], createStyleRegistry());
  const layer = state.push({ lighting: { key: { intensity: 4.2 } } }, {
    blendIn: { durationS: 0.5, ease: "linear" },
  });
  tick(state, 15);
  assertAlmostEquals(layer.weight, 0.5, 1e-12);
  assertAlmostEquals(state.vector[key], 3.2, 1e-12);
  const events = [...state.evaluate(CLOCK, [], [])];
  for (let i = 0; i < 14 && events.length === 0; i++) events.push(...state.evaluate(CLOCK, [], []));
  assertEquals(events, [{ id: 1, kind: "layerIn", layer: "layer-1" }]);
  assertEquals(layer.weight, 1);
  layer.release({ blendOut: { durationS: 0.1 } });
  tick(state, 5);
  assertEquals(state.layers().length, 1, "still fading out");
  const out = [...state.evaluate(CLOCK, [], [])];
  assertEquals(out, [{ id: 1, kind: "layerOut", layer: "layer-1" }]);
  assertEquals([state.layers().length, state.vector[key]], [0, 2.2]);
});

Deno.test("more than 32 layers: TAE4011 once, the lowest-priority ones are skipped", () => {
  const logs = captureLogs();
  try {
    const state = createStyleState("diorama", [], createStyleRegistry());
    state.push({ lighting: { key: { intensity: 7 } } }, { id: "lowest", priority: 0 });
    for (let i = 0; i < MAX_ACTIVE_LAYERS; i++) state.push({ post: { grain: 0.01 } });
    tick(state, 3);
    assertEquals(state.vector[key], 2.2, "the lowest layer is skipped");
    assertEquals(state.layers().length, MAX_ACTIVE_LAYERS);
    const warnings = logs.records.filter((record) => record.code === "TAE4011");
    assertEquals(warnings.length, 1);
  } finally {
    logs.dispose();
  }
});

Deno.test("TAE4012: transition, push, setWeight or a static override with another projection; set is allowed", () => {
  const registry = orthoRegistry();
  const state = createStyleState("diorama", [], registry);
  code(() => state.transition("ortho" as never), "TAE4012");
  code(() => state.push("orthoLayer"), "TAE4012");
  code(() => state.push({ camera: { projection: "nearOrtho" } }), "TAE4012");
  code(() => state.set("diorama", [{ camera: { projection: "nearOrtho" } }]), "TAE4012");
  assertEquals(state.layers(), [], "failed pushes leave nothing behind");
  const sameProjection = state.push({ camera: { projection: "perspective" } });
  state.set("ortho" as never);
  assertEquals(state.preset.camera.projection, "nearOrtho");
  code(() => sameProjection.setWeight(0.5), "TAE4012");
  // The materialized projection always comes from the base, never from a layer.
  tick(state);
  assertEquals(state.preset.camera.projection, "nearOrtho");
});

Deno.test("static overrides of set apply in order at full weight", () => {
  const state = createStyleState("diorama", [], createStyleRegistry());
  state.set({ blend: { diorama: 1 }, overrides: [{ post: { grain: 0.5 } }] }, [{
    post: { grain: 0.1 },
  }]);
  assertEquals(state.vector[grain], 0.1);
  assertEquals(state.base.overrides, 2);
});
