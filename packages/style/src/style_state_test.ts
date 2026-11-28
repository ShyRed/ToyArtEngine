import { assert, assertEquals, assertNotStrictEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { dioramaPreset } from "./presets/diorama.ts";
import { createStyleRegistry } from "./style_registry.ts";
import { createStyleState, type StyleStateInternal } from "./style_state.ts";
import { encodeStyle } from "./vector/encode_style.ts";
import { styleChannel } from "./vector/style_layout.ts";

/** The Tick time style.evaluate reads (60 Hz). */
const CLOCK = { fixedDelta: 1 / 60 };

function tick(state: StyleStateInternal, ticks = 1) {
  let finished: unknown[] = [];
  for (let i = 0; i < ticks; i++) finished = [...state.evaluate(CLOCK, [], [])];
  return finished;
}

Deno.test("the M01 shape is kept: preset, version, set; vector and previousVector are stable arrays", () => {
  const state = createStyleState("diorama", [], createStyleRegistry());
  assertEquals([state.preset.id, state.version], ["diorama", 1]);
  assertEquals(state.preset, dioramaPreset);
  assertEquals(Array.from(state.vector), Array.from(encodeStyle(dioramaPreset)));
  const vector = state.vector;
  state.set("storybook");
  assertEquals(state.vector === vector, true, "the vector is updated in place");
  assertEquals(state.base, { blend: { storybook: 1 }, overrides: 0 });
});

Deno.test("set replaces preset and both vectors; previous equals current", () => {
  const state = createStyleState("diorama", [], createStyleRegistry());
  const toon = styleChannel("shading.mode=toon");
  assertEquals(state.vector[toon], 0);
  state.set("storybook");
  assertEquals(state.preset.id, "storybook");
  assertEquals([state.vector[toon], state.previousVector[toon]], [1, 1]);
  assertEquals(Array.from(state.previousVector), Array.from(state.vector));
  assertEquals(Array.from(state.paletteVector.previous), Array.from(state.paletteVector.values));
  assertEquals(state.version, 2);
});

Deno.test("a failed set changes nothing (vectors, palette layout, version)", () => {
  const state = createStyleState("diorama", [], createStyleRegistry());
  const before = Array.from(state.vector);
  const slots = state.paletteVector.slotCount;
  assertThrows(() => state.set({ blend: {} }));
  const invalid = assertThrows(() =>
    state.set("diorama", [{
      palette: { slots: { "brand-new": "#123456" } },
      camera: { near: 900 },
    }])
  );
  assert(isToyArtError(invalid, "TAE4001"));
  assertEquals([state.preset.id, state.version, state.layoutVersion], ["diorama", 1, 1]);
  assertEquals(Array.from(state.vector), before);
  assertEquals(state.paletteVector.slotCount, slots);
  assertEquals(state.paletteVector.indexOf("brand-new"), -1);
});

Deno.test("preset is materialized at most once per version", () => {
  const state = createStyleState("diorama", [], createStyleRegistry());
  const first = state.preset;
  assert(Object.isFrozen(first));
  assertEquals(state.preset === first, true);
  tick(state, 3); // nothing changes: same version, same object
  assertEquals(state.preset === first, true);
  state.push({ rim: { intensity: 0.9 } });
  tick(state);
  assertEquals(state.version, 2);
  const second = state.preset;
  assertNotStrictEquals(second, first);
  assertEquals(second.rim.intensity, 0.9);
  assertEquals(state.preset === second, true);
});

Deno.test("transition and push start at the next evaluate; only set is immediate", () => {
  const state = createStyleState("diorama", [], createStyleRegistry());
  const key = styleChannel("lighting.key.intensity");
  state.transition("storybook", { durationS: 0 });
  const layer = state.push({ lighting: { key: { intensity: 9 } } }, { priority: 300 });
  assertEquals(state.vector[key], 2.2);
  assertEquals([state.transitioning, layer.weight], [true, 0]);
  tick(state);
  assertEquals(state.vector[key], 9);
  assertEquals([state.transitioning, layer.weight, state.preset.id], [false, 1, "storybook"]);
});

Deno.test("transition validates options (TAE4009) and push validates ids (TAE4007)", () => {
  const state = createStyleState("diorama", [], createStyleRegistry());
  const badEase = assertThrows(() => state.transition("storybook", { ease: "bouncy" as never }));
  assert(isToyArtError(badEase, "TAE4009"));
  assert(
    isToyArtError(assertThrows(() => state.transition("storybook", { durationS: -1 })), "TAE4009"),
  );
  assert(
    isToyArtError(assertThrows(() => state.transition("storybook", { durationS: NaN })), "TAE4009"),
  );
  assert(isToyArtError(assertThrows(() => state.push({}, { weight: 2 })), "TAE4009"));
  assert(isToyArtError(assertThrows(() => state.push("nope")), "TAE4007"));
  const layer = state.push("reduceMotion");
  assertEquals(state.layers(), [{
    id: "reduceMotion",
    kind: "accessibility",
    weight: 0,
    priority: 1000,
  }]);
  const duplicate = assertThrows(() => state.push("reduceMotion"));
  assert(isToyArtError(duplicate, "TAE4007"));
  assert(isToyArtError(assertThrows(() => layer.setWeight(-0.1)), "TAE4009"));
  layer.release();
  assertEquals(layer.released, true);
  const finished = tick(state);
  assertEquals(finished, [{ id: 1, kind: "layerOut", layer: "reduceMotion" }]);
  assertEquals(state.layers().length, 0);
});

Deno.test("transitioning covers transitions and layer fades", () => {
  const state = createStyleState("diorama", [], createStyleRegistry());
  const layer = state.push({ post: { grain: 0 } }, { blendIn: { durationS: 0.1 } });
  assertEquals(state.transitioning, true);
  tick(state, 6);
  assertEquals([state.transitioning, layer.weight], [false, 1]);
  layer.setWeight(0.5, { durationS: 0.05 });
  assertEquals(state.transitioning, true);
  tick(state, 3);
  assertEquals([state.transitioning, layer.weight], [false, 0.5]);
});

Deno.test("§15.8: a 50/50 blend is a mix in the vector and in the materialized preset", () => {
  const state = createStyleState(
    { blend: { diorama: 0.5, storybook: 0.5 } },
    [],
    createStyleRegistry(),
  );
  assertEquals(state.preset.lighting.key.intensity, (2.2 + 2.6) / 2);
  assertEquals(state.vector[styleChannel("shading.mode=toon")], 0.5);
  assertEquals(state.preset.shading.mode, "toon", "discrete: tie -> later key");
});

Deno.test("a released layer's id can be pushed again while it fades out, and in the same Tick", () => {
  const registry = createStyleRegistry();
  registry.registerLayer("cave", { lighting: { key: { intensity: 1.2 } } });
  const state = createStyleState("diorama", [], registry);
  const cave = state.push("cave", { blendIn: { durationS: 0.8 } });
  tick(state, 60);
  cave.release({ blendOut: { durationS: 0.8 } });
  tick(state);
  const again = state.push("cave", { blendIn: { durationS: 0.8 } }); // the player came back
  assertEquals(again.id, "cave");
  tick(state, 60);
  assertEquals(state.layers().filter((layer) => layer.id === "cave").length, 1, "old one gone");
  assertEquals(again.weight, 1);
  const flash = state.push({ post: { grain: 0.02 } }, { id: "flash" });
  flash.release();
  state.push({ post: { grain: 0.02 } }, { id: "flash" }); // release, then push, same Tick
  assertThrows(() => state.push({ post: { grain: 0.03 } }, { id: "flash" }), Error, "TAE4007");
});

Deno.test("layer fades given options without durationS take the 2 s default; no options = instant", () => {
  const state = createStyleState("diorama", [], createStyleRegistry());
  const eased = state.push({ post: { grain: 0.02 } }, { blendIn: { ease: "linear" } });
  tick(state);
  assertEquals(eased.weight, 1 / 120, "blendIn: one Tick of a 2 s fade");
  tick(state, 119);
  assertEquals(eased.weight, 1);
  eased.setWeight(0, { ease: "linear" });
  tick(state);
  assertEquals(eased.weight, 1 - 1 / 120, "setWeight with options fades over 2 s");
  eased.setWeight(1);
  tick(state);
  assertEquals(eased.weight, 1, "setWeight without options is instant");
  eased.release({ blendOut: { ease: "linear" } });
  tick(state);
  assertEquals(eased.weight, 1 - 1 / 120, "blendOut with options fades over 2 s");
  const instant = state.push({ post: { grain: 0.03 } });
  tick(state);
  assertEquals(instant.weight, 1, "push without blendIn is instant");
});
