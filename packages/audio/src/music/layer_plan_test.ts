/**
 * The layer plan (M15 contract §5.2): thresholds, the hold rule and overrides.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { MusicLayerSpec } from "@toyart/procgen";
import { LayerPlan, planLayers } from "./layer_plan.ts";

const LAYERS: readonly MusicLayerSpec[] = [
  { name: "base", threshold: 0 },
  { name: "melody", threshold: 0.4 },
  { name: "world", threshold: null },
];
const NONE = new Map<string, boolean>();

/** The active flags in layer order. */
const actives = (states: readonly { readonly active: boolean }[]) => states.map((s) => s.active);

Deno.test("layers follow the intensity thresholds; a null threshold needs an override", () => {
  const states = planLayers(LAYERS, [], 0.5, NONE, 0);
  assertEquals(actives(states), [true, true, false]);
  assertEquals(states[1], { name: "melody", active: true, override: null, sinceBar: 0 });
  assertEquals(actives(planLayers(LAYERS, [], 1, new Map([["world", true]]), 0)), [
    true,
    true,
    true,
  ]);
});

Deno.test("a layer that turned on holds for LAYER_HOLD_BARS bars", () => {
  const on = planLayers(LAYERS, [], 0.5, NONE, 4);
  const early = planLayers(LAYERS, on, 0.1, NONE, 5);
  assertEquals(early[1].active, true, "held in bar 5");
  assertEquals(early[1].sinceBar, 4);
  const later = planLayers(LAYERS, early, 0.1, NONE, 6);
  assertEquals(later[1].active, false, "released after two bars");
  assertEquals(later[1].sinceBar, 6);
});

Deno.test("overrides ignore the hold and win over the intensity", () => {
  const on = planLayers(LAYERS, [], 0.5, NONE, 4);
  const off = planLayers(LAYERS, on, 0.5, new Map([["melody", false]]), 5);
  assertEquals(off[1], { name: "melody", active: false, override: false, sinceBar: 5 });
  const back = planLayers(LAYERS, off, 0.5, NONE, 6);
  assertEquals(back[1].active, true, "null override follows the intensity again");
});

Deno.test("LayerPlan.apply updates in place and reports the changed layers as bits", () => {
  const plan = new LayerPlan(LAYERS, 0, NONE, 0);
  assertEquals(actives(plan.states), [true, false, false]);
  assertEquals(plan.apply(0, NONE, 1), 0, "no change");
  assertEquals(plan.apply(0.6, new Map([["world", true]]), 2), 0b110);
  assertEquals(plan.apply(0, NONE, 3), 0, "both held: a cleared override follows the hold");
  assertEquals(plan.apply(0, NONE, 4), 0b110);
});
