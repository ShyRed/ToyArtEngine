/**
 * The preview rasterizer (M11 §14.1, ADR 0081): background, palette colors, toon bands,
 * silhouette edges, framing and deterministic bytes.
 */

import { assert, assertEquals, assertNotEquals } from "@std/assert";
import { dioramaPreset } from "@toyart/style";
import { generatedMesh, roundedBox } from "@toyart/procgen/generators";
import { linearToSrgbByte, previewLightDirection, previewPalette } from "./preview_palette.ts";
import { ORIGIN_PLACEMENT, previewCamera } from "./preview_view.ts";
import { rasterize, type SceneItem } from "./rasterize.ts";

const palette = previewPalette(dioramaPreset);

function box(slot: string): SceneItem {
  const mesh = generatedMesh([
    roundedBox({ size: { x: 1, y: 1, z: 1 }, slot, family: "clay", radius: 0.05 }),
  ]);
  return { mesh, placements: [ORIGIN_PLACEMENT] };
}

function render(items: readonly SceneItem[], view: "three-quarter" | "top" = "three-quarter") {
  const camera = previewCamera(view);
  const light = previewLightDirection(dioramaPreset, camera.yawDeg);
  return rasterize(items, { size: 64, camera, light, palette });
}

function pixel(image: { width: number; rgba: Uint8Array }, x: number, y: number): number[] {
  const offset = (y * image.width + x) * 4;
  return [...image.rgba.subarray(offset, offset + 4)];
}

const srgb = (linear: readonly number[]) => linear.map(linearToSrgbByte);

Deno.test("the background is the warm-paper slot and the image is opaque", () => {
  const image = render([box("tomato")]);
  assertEquals(image.width, 64);
  assertEquals(image.height, 64);
  assertEquals(pixel(image, 0, 0), [...srgb(palette.background), 255]);
  for (let i = 3; i < image.rgba.length; i += 4) assertEquals(image.rgba[i], 255);
});

Deno.test("the mesh is framed in the middle and drawn in its slot color", () => {
  const image = render([box("tomato")]);
  const center = pixel(image, 32, 32);
  assertNotEquals(center.slice(0, 3), srgb(palette.background));
  // Reddish: the tomato slot dominates, whatever the toon band.
  assert(center[0] > center[1] && center[0] > center[2], JSON.stringify(center));
  // Framed with a margin: the corners stay background.
  assertEquals(pixel(image, 2, 62).slice(0, 3), srgb(palette.background));
});

Deno.test("the toon ramp lights the top face and darkens the face turned from the key light", () => {
  const image = render([box("cream")]);
  // In the 3/4 view the top face is above the center, the two side faces left and right below;
  // the key light comes from above, behind the camera's left shoulder.
  const top = pixel(image, 32, 16);
  const left = pixel(image, 22, 40);
  const right = pixel(image, 42, 40);
  const lightness = (p: number[]) => p[0] + p[1] + p[2];
  assert(lightness(right) < lightness(top), `${right} vs ${top}`);
  assert(lightness(right) < lightness(left), `${right} vs ${left}`);
});

Deno.test("a silhouette edge is darker than the face next to it", () => {
  const image = render([box("cream")]);
  let row = -1;
  // The first non-background pixel of the middle column is on the outline.
  for (let y = 0; y < 64 && row < 0; y++) {
    if (pixel(image, 32, y).join() !== [...srgb(palette.background), 255].join()) row = y;
  }
  assert(row > 0, "found the top silhouette");
  const edge = pixel(image, 32, row + 1);
  const inside = pixel(image, 32, row + 6);
  assert(edge[0] + edge[1] + edge[2] < inside[0] + inside[1] + inside[2], `${edge} vs ${inside}`);
});

Deno.test("an unknown Palette Slot draws as ink, not as a crash", () => {
  const image = render([box("no-such-slot")]);
  const center = pixel(image, 32, 32);
  assert(center[0] < 120 && center[1] < 120, JSON.stringify(center));
});

Deno.test("rasterizing is deterministic and the views differ", () => {
  const items = [box("wood"), {
    ...box("canopy"),
    placements: [{ x: 1.5, y: 0, z: -1, yaw: 0.7, scale: 0.5 }],
  }];
  assertEquals(render(items).rgba, render(items).rgba);
  assertNotEquals(render(items).rgba, render(items, "top").rgba);
});

Deno.test("an empty scene is plain background", () => {
  const image = render([]);
  assertEquals(pixel(image, 32, 32), [...srgb(palette.background), 255]);
});
