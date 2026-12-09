/**
 * The toy material cache (STY-08, M03 contract §6.5, invariant U7): keyed by references,
 * reference counted with an idle cap, per-material uniforms written from the Style and Palette
 * Vectors, and a palette change never re-keys a material.
 *
 * @module
 */

import {
  assert,
  assertAlmostEquals,
  assertEquals,
  assertNotStrictEquals,
  assertStrictEquals,
} from "@std/assert";
import { oklabToLinearSrgb } from "@toyart/style";
import type { MaterialKeyParts } from "../../materials/material_key.ts";
import { styleFixture } from "../../materials/style_state_fixture.ts";
import { StyleUniforms } from "../style_uniforms.ts";
import { recordingThree } from "../three_stand_in.ts";
import { pulsePhaseSlot } from "../tick_phases.ts";
import { MAX_IDLE_MATERIALS, ToyMaterials } from "./toy_materials.ts";

const FELT: MaterialKeyParts = {
  family: "felt",
  colorRef: "felt-grass",
  roleClass: "environment",
  parallaxLayer: -1,
  rimScale: 1,
  kind: "solid",
};

function setup(spec: "diorama" | "storybook" = "diorama") {
  const { three, recorder } = recordingThree();
  const uniforms = new StyleUniforms(three);
  const materials = new ToyMaterials(three, uniforms.shared);
  const fixture = styleFixture(spec);
  uniforms.upload(fixture.style, 1);
  materials.applyStyle(uniforms, fixture.style);
  return { three, recorder, uniforms, materials, ...fixture };
}

/** "#000001", "#000002", ... */
function hexOf(index: number): string {
  return `#${index.toString(16).padStart(6, "0").toUpperCase()}`;
}

Deno.test("acquire shares one material per key; release keeps it for reuse", () => {
  const { materials } = setup();
  const first = materials.acquire(FELT);
  assertStrictEquals(materials.acquire({ ...FELT }), first);
  assertNotStrictEquals(materials.acquire({ ...FELT, roleClass: "gameplay" }), first);
  assertNotStrictEquals(materials.acquire({ ...FELT, parallaxLayer: 2 }), first);
  assertNotStrictEquals(materials.acquire({ ...FELT, kind: "cutoutFront" }), first);
  assertStrictEquals(materials.acquire({ ...FELT, rimScale: 1.02 }), first, "rimScale quantized");
  materials.release(first);
  materials.release(first);
  assertStrictEquals(materials.acquire(FELT), first, "an idle material is reused");
});

Deno.test("unused materials are disposed once more than 64 pile up; used ones stay", () => {
  const { materials } = setup();
  const kept = materials.acquire(FELT);
  let previous = kept;
  for (let index = 1; index <= 200; index++) {
    const next = materials.acquire({ ...FELT, colorRef: hexOf(index) });
    if (previous !== kept) materials.release(previous);
    previous = next;
  }
  assert(materials.size <= MAX_IDLE_MATERIALS + 2, `cache size ${materials.size}`);
  assert(materials.entryOf(kept) !== undefined, "the used material survives");
  assert(materials.entryOf(previous) !== undefined);
});

Deno.test("applyStyle writes the family values and the palette slot as linear base color", () => {
  const { materials, style } = setup();
  const entry = materials.acquireEntry(FELT);
  const u = entry.handle.uniforms;
  assertEquals(u.roughness.value, 0.95);
  assertEquals(u.sheenAmount.value, 0.8);
  assertEquals(u.specularWeight.value, 0);
  assertAlmostEquals(u.detailFrequency.value, 500, 1e-9);
  assertEquals(u.detailStrength.value, 1);
  // Environment materials scale the rim by rim.environmentScale (Diorama 0.3).
  assertAlmostEquals(u.rimScale.value, 0.3, 1e-12);
  const index = style.paletteVector.indexOf("felt-grass");
  const lab = style.paletteVector.values;
  const expected = oklabToLinearSrgb(lab[index * 3], lab[index * 3 + 1], lab[index * 3 + 2], [
    0,
    0,
    0,
  ]);
  const base = u.baseColor.value;
  assertAlmostEquals(base.r, expected[0], 1e-9);
  assertAlmostEquals(base.g, expected[1], 1e-9);
  assertAlmostEquals(base.b, expected[2], 1e-9);
});

Deno.test("gameplay materials keep rimScale × 1; Parallax Layer uniforms come from parallax.l<n>", () => {
  const { materials } = setup("storybook");
  const hero = materials.acquireEntry({ ...FELT, roleClass: "gameplay", rimScale: 1.5 });
  assertAlmostEquals(hero.handle.uniforms.rimScale.value, 1.5, 1e-12);
  const far = materials.acquireEntry({ ...FELT, parallaxLayer: 4 });
  assert(far.handle.uniforms.parallaxTint.value > 0, "L4 tints toward horizon");
  const none = materials.acquireEntry(FELT);
  assertEquals(
    [none.handle.uniforms.parallaxTint.value, none.handle.uniforms.parallaxContrast.value],
    [0, 1],
  );
});

Deno.test("a palette or preset change is a uniform write: no re-key, no new material (U7)", () => {
  const { materials, uniforms, style, simulation } = setup();
  const material = materials.acquire(FELT);
  const before = materials.size;
  const red = materials.acquireEntry(FELT).handle.uniforms.baseColor.value.r;
  style.set("storybook");
  simulation.step(1);
  uniforms.upload(style, 1);
  materials.applyStyle(uniforms, style);
  assertStrictEquals(materials.acquire(FELT), material);
  assertEquals(materials.size, before);
  assert(materials.acquireEntry(FELT).handle.uniforms.baseColor.value.r !== red);
});

Deno.test("an unknown slot draws magenta and warns once; a hex reference is constant", () => {
  const { materials } = setup();
  const missing = materials.acquireEntry({ ...FELT, colorRef: "no-such-slot" });
  const color = missing.handle.uniforms.baseColor.value;
  assertAlmostEquals(color.r, 1, 1e-6);
  assertAlmostEquals(color.g, 0, 1e-6);
  assertAlmostEquals(color.b, 1, 1e-6);
  const hex = materials.acquireEntry({ ...FELT, colorRef: "#FFFFFF" });
  assertAlmostEquals(hex.handle.uniforms.baseColor.value.g, 1, 1e-6);
});

Deno.test("setMaterialClass swaps every graph to the new class", () => {
  const { materials } = setup();
  const entry = materials.acquireEntry(FELT);
  assertEquals(entry.handle.graph.materialClass, "full");
  materials.setMaterialClass("lite");
  assertEquals(entry.handle.graph.materialClass, "lite");
  const later = materials.acquireEntry({ ...FELT, colorRef: "coral" });
  assertEquals(later.handle.graph.materialClass, "lite", "new materials use the current class");
});

Deno.test("emissive pulse: each material reads its family's integrated phase every Frame", () => {
  const { three } = recordingThree();
  const uniforms = new StyleUniforms(three);
  const phases = new Float64Array(32);
  const materials = new ToyMaterials(three, uniforms.shared, { pulsePhases: phases });
  const fixture = styleFixture("diorama");
  uniforms.upload(fixture.style, 1);
  materials.applyStyle(uniforms, fixture.style);
  const felt = materials.acquireEntry(FELT);
  const clay = materials.acquireEntry({ ...FELT, family: "clay" });
  phases[pulsePhaseSlot("felt")] = 0.25;
  phases[pulsePhaseSlot("clay")] = 0.75;
  materials.applyPulsePhases(); // runs on Frames without a style change too
  assertEquals(felt.handle.uniforms.emissivePulsePhase.value, 0.25);
  assertEquals(clay.handle.uniforms.emissivePulsePhase.value, 0.75);
});

Deno.test("M21 §11.2: warm-up draws share the generated material but bind no Texture Bake", () => {
  const { materials } = setup();
  const calls: string[] = [];
  materials.setBakeHooks({
    attach: () => {},
    used: (entry, used) => calls.push(`${entry.kind}:${used}`),
    detach: () => {},
  });
  const generated = materials.generatedMaterials();
  const warmUp = generated.acquire("clay", false, null, "warmUp");
  assertEquals(calls, [], "a warm-up draw alone binds no bake");
  const drawn = generated.acquire("clay", false);
  assertStrictEquals(drawn, warmUp, "one material, so the warm-up compiles the drawn pipeline");
  assertEquals(calls, ["generated:true"], "content that draws binds the bake");
  generated.release(warmUp, "warmUp");
  assertEquals(calls, ["generated:true"], "the warm-up ending keeps the drawn content's bake");
  generated.release(drawn);
  assertEquals(calls, ["generated:true", "generated:false"]);
  // Released warm-up references never unbind the bake of drawing content.
  const again = generated.acquire("clay", false);
  generated.release(again, "warmUp");
  assertEquals(materials.entryOf(again)!.references, 1, "a warm-up release without one is ignored");
});
