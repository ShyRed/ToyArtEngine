import { assertAlmostEquals, assertEquals } from "@std/assert";
import {
  clampCutoutSize,
  cutoutEdgeColor,
  cutoutEdgeThickness,
  cutoutOutlineColor,
  cutoutOutlineWidthPx,
  type OklabColor,
} from "./cutout_params.ts";

const out = (): OklabColor => ({ l: 0, a: 0, b: 0 });

Deno.test("edge thickness: 0.03 m up to 3 m tall, 1 % of the height above, authored wins", () => {
  assertEquals(cutoutEdgeThickness(0.5, 0), 0.03);
  assertEquals(cutoutEdgeThickness(3, 0), 0.03);
  assertAlmostEquals(cutoutEdgeThickness(12, 0), 0.12, 1e-12);
  assertAlmostEquals(cutoutEdgeThickness(60, 0), 0.6, 1e-12);
  assertEquals(cutoutEdgeThickness(12, 0.05), 0.05);
});

Deno.test("edge band color: OKLab L + 0.10, chroma x 0.5", () => {
  const edge = cutoutEdgeColor({ l: 0.6, a: 0.1, b: -0.04 }, out());
  assertAlmostEquals(edge.l, 0.7, 1e-12);
  assertAlmostEquals(edge.a, 0.05, 1e-12);
  assertAlmostEquals(edge.b, -0.02, 1e-12);
  assertEquals(cutoutEdgeColor({ l: 0.97, a: 0, b: 0 }, out()).l, 1);
});

Deno.test("outline color: front L x 0.55, hue halfway to ink, never below L 0.22", () => {
  const ink = { l: 0.3, a: 0.02, b: -0.06 };
  const outline = cutoutOutlineColor({ l: 0.8, a: 0.1, b: 0.04 }, ink, out());
  assertAlmostEquals(outline.l, 0.44, 1e-12);
  assertAlmostEquals(outline.a, 0.06, 1e-12);
  assertAlmostEquals(outline.b, -0.01, 1e-12);
  assertEquals(cutoutOutlineColor({ l: 0.3, a: 0, b: 0 }, ink, out()).l, 0.22);
});

Deno.test("outline width: px at 1080 p scaled by the viewport height, 1 px floor, 0 = none", () => {
  assertEquals(cutoutOutlineWidthPx(1, 1080), 1);
  assertEquals(cutoutOutlineWidthPx(2, 2160), 4);
  assertEquals(cutoutOutlineWidthPx(1, 360), 1);
  assertEquals(cutoutOutlineWidthPx(0, 1080), 0);
  assertEquals(clampCutoutSize(0.001), 0.01);
  assertEquals(clampCutoutSize(2), 2);
});
