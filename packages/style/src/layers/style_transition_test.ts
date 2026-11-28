import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { ease } from "@toyart/core";
import { dioramaPreset } from "../presets/diorama.ts";
import { storybookPreset } from "../presets/storybook.ts";
import { createStyleRegistry } from "../style_registry.ts";
import { createStyleState, type StyleStateInternal } from "../style_state.ts";
import { oklabToHex } from "../vector/oklab.ts";
import { styleChannel } from "../vector/style_layout.ts";

/** The Tick time style.evaluate reads (60 Hz). */
const CLOCK = { fixedDelta: 1 / 60 };
const key = styleChannel("lighting.key.intensity");
const toon = styleChannel("shading.mode=toon");
const D_KEY = dioramaPreset.lighting.key.intensity;
const S_KEY = storybookPreset.lighting.key.intensity;

function step(state: StyleStateInternal) {
  return [...state.evaluate(CLOCK, [], [])];
}

Deno.test("a 2 s transition at 60 Hz takes 120 Ticks; progress follows the ease", () => {
  const state = createStyleState("diorama", [], createStyleRegistry());
  const transition = state.transition("storybook", { durationS: 2, ease: "easeInOutSine" });
  assertEquals([transition.progress, transition.done], [0, false]);
  for (let t = 1; t < 120; t++) {
    assertEquals(step(state), [], `tick ${t}`);
    assertAlmostEquals(transition.progress, ease("easeInOutSine", t / 120), 1e-12);
    assertAlmostEquals(state.vector[key], D_KEY + (S_KEY - D_KEY) * transition.progress, 1e-12);
    assertEquals(state.transitioning, true);
  }
  assertEquals(step(state), [{ id: transition.id, kind: "transition", layer: "" }]);
  assertEquals([transition.progress, transition.done, state.transitioning], [1, true, false]);
  assertEquals(state.vector[key], S_KEY);
  assertEquals(state.base, { blend: { storybook: 1 }, overrides: 0 });
  assertEquals(state.preset, storybookPreset);
  assertEquals(step(state), [], "finished once");
});

Deno.test("discrete fields switch at ease(t) >= 0.5; weights blend", () => {
  const state = createStyleState("diorama", [], createStyleRegistry());
  state.transition("storybook", { durationS: 1, ease: "linear" });
  for (let t = 1; t <= 29; t++) step(state);
  assertEquals(state.preset.shading.mode, "soft");
  assertAlmostEquals(state.vector[toon], 29 / 60, 1e-12);
  step(state); // t = 30: ease 0.5
  assertEquals(state.preset.shading.mode, "toon");
  assertEquals(state.preset.post.grade.lift, "horizon", "StyleColor references are discrete");
});

Deno.test("overshooting eases extrapolate scalars but clamp weights to 0..1", () => {
  const state = createStyleState("diorama", [], createStyleRegistry());
  state.transition("storybook", { durationS: 1, ease: "easeOutBack" });
  let overshoot = false;
  for (let t = 1; t < 60; t++) {
    step(state);
    if (state.vector[key] > S_KEY) overshoot = true;
    assert(state.vector[toon] >= 0 && state.vector[toon] <= 1);
  }
  assert(overshoot, "the back curve overshoots the target");
});

Deno.test("cancel keeps the in-between base without a jump", () => {
  const state = createStyleState("diorama", [], createStyleRegistry());
  const transition = state.transition("storybook", { durationS: 2, ease: "linear" });
  for (let t = 0; t < 30; t++) step(state);
  const midway = state.vector[key];
  assertAlmostEquals(midway, D_KEY + (S_KEY - D_KEY) * 0.25, 1e-12);
  transition.cancel();
  assertEquals([transition.done, state.transitioning], [true, false]);
  assertEquals(step(state), [], "a cancelled transition emits nothing");
  assertEquals(state.vector[key], midway);
  assertEquals(state.previousVector[key], midway, "no jump");
  step(state);
  assertEquals(state.vector[key], midway);
});

Deno.test("a transition during a transition starts from the in-between value", () => {
  const state = createStyleState("diorama", [], createStyleRegistry());
  const first = state.transition("storybook", { durationS: 2, ease: "linear" });
  for (let t = 0; t < 60; t++) step(state);
  const midway = state.vector[key];
  assertAlmostEquals(midway, (D_KEY + S_KEY) / 2, 1e-12);
  const second = state.transition("diorama", { durationS: 1, ease: "linear" });
  assertEquals(first.done, true, "superseded");
  step(state);
  assertAlmostEquals(state.vector[key], midway + (D_KEY - midway) / 60, 1e-12);
  for (let t = 1; t < 60; t++) step(state);
  assertEquals([second.done, state.vector[key]], [true, D_KEY]);
});

Deno.test("durationS 0 behaves like set at the next evaluate; layers keep applying during a transition", () => {
  const state = createStyleState("diorama", [], createStyleRegistry());
  state.push({ post: { grain: 0 } });
  const instant = state.transition({ blend: { storybook: 1 } }, { durationS: 0 });
  assertEquals(state.preset.id, "diorama");
  assertEquals(step(state), [{ id: instant.id, kind: "transition", layer: "" }]);
  assertEquals([state.preset.id, state.preset.post.grain], ["storybook", 0]);
  assertEquals(state.vector[styleChannel("post.grain")], 0);
});

Deno.test("durationS 0 writes both vectors like set: render never lerps across the change", () => {
  const state = createStyleState("diorama", [], createStyleRegistry());
  state.transition("storybook", { durationS: 0 });
  step(state);
  assertEquals([state.previousVector[toon], state.vector[toon]], [1, 1]);
  assertEquals(Array.from(state.previousVector), Array.from(state.vector));
  assertEquals(Array.from(state.paletteVector.previous), Array.from(state.paletteVector.values));
  state.transition("diorama", { durationS: 1 });
  step(state);
  assert(state.previousVector[key] !== state.vector[key], "a timed transition still lerps");
});

Deno.test("a slot reference keeps resolving to its slot after a failed transition rolled the index back", () => {
  const registry = createStyleRegistry();
  registry.registerPreset({
    ...structuredClone(dioramaPreset),
    id: "ortho",
    camera: { ...dioramaPreset.camera, projection: "nearOrtho" },
  });
  const state = createStyleState("diorama", [], registry);
  assertThrows(
    () =>
      state.transition({
        blend: { ortho: 1 },
        overrides: [{ palette: { slots: { "zz-slot": "#112233" } }, rim: { color: "zz-slot" } }],
      }),
    Error,
    "TAE4012",
  );
  state.push({ palette: { slots: { "yy-slot": "#00FF00" } } }, { id: "green" });
  step(state);
  state.push({ palette: { slots: { "zz-slot": "#112233" } }, rim: { color: "zz-slot" } }, {
    id: "zz",
  });
  step(state);
  const rim = styleChannel("rim.color");
  assertEquals(
    oklabToHex(state.vector[rim], state.vector[rim + 1], state.vector[rim + 2]),
    "#112233",
  );
});
