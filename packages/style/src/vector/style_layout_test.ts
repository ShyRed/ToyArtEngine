import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { MATERIAL_FAMILIES } from "../families.ts";
import { findStyleChannel, STYLE_LAYOUT, styleChannel } from "./style_layout.ts";

Deno.test("the layout fits in 1024 floats and offsets are contiguous", () => {
  assert(STYLE_LAYOUT.size <= 1024, `size ${STYLE_LAYOUT.size}`);
  let offset = 0;
  for (const channel of STYLE_LAYOUT.channels) {
    assertEquals(channel.offset, offset, channel.path);
    offset += channel.kind === "color" ? 3 : 1;
  }
  assertEquals(offset, STYLE_LAYOUT.size);
  const paths = STYLE_LAYOUT.channels.map((channel) => channel.path);
  assertEquals(new Set(paths).size, paths.length, "paths are unique");
});

Deno.test("enum one-hot, list membership, booleans and angles", () => {
  assertEquals(findStyleChannel("shading.mode=soft")?.kind, "weight");
  assertEquals(findStyleChannel("shading.mode=toon")?.kind, "weight");
  assertEquals(findStyleChannel("outline.targets=hazards")?.kind, "weight");
  assertEquals(findStyleChannel("lighting.shadows.enabled")?.kind, "weight");
  assertEquals(findStyleChannel("lighting.key.space=camera")?.kind, "weight");
  assertEquals(findStyleChannel("camera.yawDeg")?.kind, "angle");
  assertEquals(findStyleChannel("outline.hueDeg")?.kind, "angle");
  assertEquals(findStyleChannel("lighting.key.azimuthDeg")?.kind, "angle");
  assertEquals(findStyleChannel("sky.sun.azimuthDeg")?.kind, "angle");
  // Bounded magnitudes in degrees blend linearly (a full turn is not part of their range).
  assertEquals(findStyleChannel("camera.fovDeg")?.kind, "scalar");
  assertEquals(findStyleChannel("lighting.key.elevationDeg")?.kind, "scalar");
  assertEquals(findStyleChannel("sky.sun.sizeDeg")?.kind, "scalar");
  assertEquals(findStyleChannel("lighting.key.intensity")?.kind, "scalar");
  assertEquals(findStyleChannel("animation.squashClamp.1")?.kind, "scalar");
  assertEquals(findStyleChannel("shading.bands.thresholds.3")?.kind, "scalar");
  assertEquals(findStyleChannel("shading.bands.values.4")?.kind, "scalar");
});

Deno.test("colors: hex and StyleColor fields; palette slots are not channels", () => {
  assertEquals(findStyleChannel("palette.shadowTint")?.kind, "color");
  assertEquals(findStyleChannel("rim.color")?.kind, "color");
  assert(STYLE_LAYOUT.colorRefs.includes("rim.color"));
  assert(STYLE_LAYOUT.colorRefs.includes("fog.color"));
  assert(STYLE_LAYOUT.colorRefs.includes("post.grade.lift"));
  assertEquals(STYLE_LAYOUT.channels.some((c) => c.path.startsWith("palette.slots")), false);
});

Deno.test("the DoF variant: tag weights and branch-local channels", () => {
  for (const mode of ["off", "tiltShift", "stage"]) {
    assertEquals(findStyleChannel(`post.dof.mode=${mode}`)?.kind, "weight");
  }
  assertEquals(findStyleChannel("post.dof.tiltShift.center")?.branch, "post.dof.tiltShift");
  assertEquals(findStyleChannel("post.dof.stage.maxBlurPx")?.branch, "post.dof.stage");
  assertEquals(findStyleChannel("post.dof.tiltShift.focus=depth")?.branch, "post.dof.tiltShift");
  assertEquals(findStyleChannel("post.dof.mode=stage")?.branch, undefined);
});

Deno.test("discrete fields, camera.projection included", () => {
  assert(STYLE_LAYOUT.discrete.includes("camera.projection"));
  assert(STYLE_LAYOUT.discrete.includes("vfx.palette"));
  assert(STYLE_LAYOUT.discrete.includes("ui.fontBody"));
  assert(STYLE_LAYOUT.discrete.includes("materials.felt.microDetail.recipe"));
  assertEquals(findStyleChannel("camera.projection=perspective"), undefined);
});

Deno.test("every Material Family has its channels", () => {
  for (const family of MATERIAL_FAMILIES) {
    assertEquals(findStyleChannel(`materials.${family}.roughness`)?.kind, "scalar", family);
    assertEquals(findStyleChannel(`materials.${family}.emissive.intensity`)?.kind, "scalar");
  }
});

Deno.test("styleChannel: offsets, and TAE4010 with did-you-mean for unknown paths", () => {
  assertEquals(styleChannel("camera.pitchDeg"), findStyleChannel("camera.pitchDeg")?.offset);
  const error = assertThrows(() => styleChannel("camera.pitchDg"));
  assert(isToyArtError(error, "TAE4010"));
  assert(error.message.includes("camera.pitchDeg"));
});
