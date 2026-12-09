/**
 * Lighting Moods blend value by value (M21 contract §4.2, ADR 0125): a Style Zone whose layer
 * names a Mood contributes that Mood's expanded values, so a zone at weight 0.5 sits at the OKLab
 * midpoint of the two Moods' colours and the linear midpoint of their scalars; the `mood` string
 * itself switches at weight 0.5 like every discrete field.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import { dioramaPreset } from "../presets/diorama.ts";
import type { StylePreset } from "../style_preset.ts";
import { styleTestSimulation } from "../style_test_simulation.ts";
import { expandMood } from "./expand_mood.ts";
import { hexToOklab } from "../vector/oklab.ts";
import { styleChannel } from "../vector/style_layout.ts";

const FOG = styleChannel("fog.color");
const ELEVATION = styleChannel("lighting.key.elevationDeg");
const SKY_AMOUNT = styleChannel("fog.skyAmount");
const SHAFTS = styleChannel("shafts.strength");

/** The base (warm-afternoon) fog colour as OKLab: the palette key it references, else its hex. */
function baseFogOklab(): Float64Array {
  const base = expandMood(dioramaPreset as StylePreset);
  const ref = base.fog.color;
  const hex = ref.startsWith("#") ? ref : base.palette[ref as "horizon"];
  return hexToOklab(hex);
}

/** A Simulation on Diorama with a `misty` Mood zone of `weight` around the anchor. */
function mistyZone(weight: number) {
  const { simulation, style } = styleTestSimulation({
    layers: { misty: { mood: "misty-morning" } },
  });
  simulation.world.spawn({
    transform: {},
    styleZone: { shape: "box", size: { x: 20, y: 20, z: 20 }, falloff: 0, weight, style: "misty" },
  });
  simulation.world.spawn({ transform: {}, styleAnchor: {} });
  simulation.step(1);
  return style;
}

Deno.test("a 50% Mood zone sits at the OKLab midpoint of the two Moods", () => {
  const style = mistyZone(0.5);
  const misty = dioramaPreset.moods["misty-morning"];
  const from = baseFogOklab();
  const to = hexToOklab(misty.fog!.color as string);
  for (let c = 0; c < 3; c++) {
    assertAlmostEquals(style.vector[FOG + c], (from[c] + to[c]) / 2, 1e-9, `fog channel ${c}`);
  }
  const base = expandMood(dioramaPreset as StylePreset);
  assertAlmostEquals(
    style.vector[ELEVATION],
    (base.lighting.key.elevationDeg + misty.lighting!.key!.elevationDeg!) / 2,
    1e-9,
  );
  assertAlmostEquals(
    style.vector[SKY_AMOUNT],
    (base.fog.skyAmount + misty.fog!.skyAmount!) / 2,
    1e-9,
  );
  assertAlmostEquals(
    style.vector[SHAFTS],
    (base.shafts.strength + misty.shafts!.strength!) / 2,
    1e-9,
  );
  assertEquals(style.preset.mood, "misty-morning", "the mood string switches at weight 0.5");
});

Deno.test("a full Mood zone gives the Mood's own values; below 0.5 the mood string stays", () => {
  const full = mistyZone(1);
  const to = hexToOklab(dioramaPreset.moods["misty-morning"].fog!.color as string);
  for (let c = 0; c < 3; c++) assertAlmostEquals(full.vector[FOG + c], to[c], 1e-9);
  assertEquals(mistyZone(0.25).preset.mood, dioramaPreset.mood);
});

Deno.test("a zone naming a Mood no preset defines is warned (TAE4016) and ignored", () => {
  const logs = captureLogs();
  try {
    const { simulation, style } = styleTestSimulation();
    // Registered directly (bypassing registerLayer's check) to reach the zone's runtime path.
    const registry = style.registry as unknown as { layer(id: string): unknown };
    const layer = registry.layer.bind(registry);
    registry.layer = (id: string) => id === "nightfall" ? { mood: "nightfall" } : layer(id);
    const before = style.vector[ELEVATION];
    simulation.world.spawn({ transform: {}, styleZone: { falloff: 0, style: "nightfall" } });
    simulation.world.spawn({ transform: {}, styleAnchor: {} });
    simulation.step(3);
    assertEquals(style.vector[ELEVATION], before);
    const codes = logs.records.map((record) => String(record.message));
    assertEquals(codes.filter((message) => message.includes("TAE4016")).length, 1, "once");
  } finally {
    logs.dispose();
  }
});
