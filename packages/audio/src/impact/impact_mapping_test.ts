import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  chooseSounding,
  ImpactPairTable,
  impactPitch,
  impactStrength,
  impactVolumeDb,
  SOUNDING_A,
  SOUNDING_B,
  SOUNDING_NONE,
  surfaceOf,
} from "./impact_mapping.ts";
import { SURFACE_SOFTNESS, SURFACE_SOUNDS } from "./surfaces.ts";

Deno.test("volume and pitch rise monotonically with force and follow the §12 formulas", () => {
  let lastVolume = -Infinity;
  let lastPitch = 0;
  for (let force = 0; force <= 100; force += 0.5) {
    const t = impactStrength(force, 2, 80);
    const volume = impactVolumeDb(t, 0);
    const pitch = impactPitch(t);
    assert(volume >= lastVolume && pitch >= lastPitch, `force ${force}`);
    lastVolume = volume;
    lastPitch = pitch;
  }
  assertEquals(impactStrength(1, 2, 80), 0);
  assertEquals(impactStrength(500, 2, 80), 1);
  assertAlmostEquals(impactStrength(41, 2, 80), 0.5, 1e-12);
  assertEquals(impactVolumeDb(0, -3), -27);
  assertEquals(impactVolumeDb(1, -3), -3);
  assertAlmostEquals(impactVolumeDb(0.25, 0), -12, 1e-12);
  assertAlmostEquals(impactPitch(0), 0.94, 1e-12);
  assertAlmostEquals(impactPitch(1), 1.06, 1e-12);
  assertEquals(impactStrength(5, 5, 5), 1, "a zero span is a step at maxForce");
});

Deno.test("the Surface comes from the Component, else the Material Family, else plastic", () => {
  assertEquals(surfaceOf("wood", "felt"), "wood");
  assertEquals(surfaceOf("auto", "felt"), "felt");
  assertEquals(surfaceOf("auto", "fabric"), "felt");
  assertEquals(surfaceOf("auto", "glassMarble"), "ceramic");
  assertEquals(surfaceOf("auto", "paintedMetal"), "metal");
  assertEquals(surfaceOf("auto", "clay"), "plastic");
  assertEquals(surfaceOf("auto", null), "plastic");
  assertEquals(surfaceOf("auto", "unknownFamily"), "plastic");
  assertEquals(SURFACE_SOUNDS.ceramic.sound, "sfx.woodClack");
  assertEquals(SURFACE_SOUNDS.ceramic.variation, { pitchScale: 1.8, decayScale: 1.5 });
  assertEquals(SURFACE_SOUNDS.gelWater.variation, { gainDb: -8 });
});

Deno.test("the sounding body: the one with impactSound, the dynamic one, the softer one", () => {
  const felt = SURFACE_SOFTNESS.felt;
  const metal = SURFACE_SOFTNESS.metal;
  assertEquals(chooseSounding(false, true, 0, false, true, 0), SOUNDING_NONE);
  assertEquals(chooseSounding(true, false, metal, false, true, felt), SOUNDING_A);
  assertEquals(chooseSounding(false, true, felt, true, false, metal), SOUNDING_B);
  assertEquals(chooseSounding(true, false, felt, true, true, metal), SOUNDING_B, "static never");
  assertEquals(chooseSounding(true, true, metal, true, false, felt), SOUNDING_A);
  assertEquals(chooseSounding(true, true, metal, true, true, felt), SOUNDING_B, "softer");
  assertEquals(chooseSounding(true, true, felt, true, true, metal), SOUNDING_A);
  assertEquals(chooseSounding(true, true, felt, true, true, felt), SOUNDING_A, "tie: a");
});

Deno.test("the pair table reports rising edges only", () => {
  const pairs = new ImpactPairTable();
  assert(pairs.observe(1, 2, 1, true), "first event above minForce");
  assert(!pairs.observe(2, 1, 2, true), "held contact (either order)");
  assert(!pairs.observe(1, 2, 3, false), "fell below");
  assert(pairs.observe(1, 2, 4, true), "rose again");
  assert(!pairs.observe(1, 2, 5, true));
  assert(pairs.observe(1, 2, 7, true), "a Tick without events ends the contact");
  assert(!pairs.observe(3, 4, 7, false), "a new pair below minForce is no edge");
  assert(pairs.observe(3, 4, 8, true));
});

Deno.test("the pair table holds a fixed number of slots and evicts the stalest", () => {
  const pairs = new ImpactPairTable(4);
  for (let i = 1; i <= 4; i++) pairs.observe(i, 100, i, true);
  assertEquals(pairs.size, 4);
  pairs.observe(9, 100, 5, true);
  assertEquals(pairs.size, 4);
  // Pair (1, 100) was the stalest and is gone: it counts as a new contact.
  assert(pairs.observe(1, 100, 5, true));
  // Pair (4, 100) is still tracked (seen at Tick 4; Tick 5 continues it).
  assert(!pairs.observe(4, 100, 5, true));
});
