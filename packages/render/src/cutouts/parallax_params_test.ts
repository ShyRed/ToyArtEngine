import { assertAlmostEquals, assertEquals } from "@std/assert";
import { storybookPreset } from "@toyart/style";
import { encodeStyle } from "../../../style/src/vector/encode_style.ts";
import type { OklabColor } from "./cutout_params.ts";
import { applyParallax, type ParallaxParams, readParallaxParams } from "./parallax_params.ts";

const params = (): ParallaxParams => ({ tint: -1, lightness: -1, contrast: -1 });

Deno.test("readParallaxParams: style.parallax.l<n> per layer; no layer is the identity", () => {
  const vector = encodeStyle(storybookPreset);
  for (let layer = 0; layer < 6; layer++) {
    const expected = storybookPreset.parallax[`l${layer}` as "l0"];
    const read = readParallaxParams(vector, layer, params());
    assertAlmostEquals(read.tint, expected.tint, 1e-12);
    assertAlmostEquals(read.lightness, expected.lightness, 1e-12);
    assertAlmostEquals(read.contrast, expected.contrast, 1e-12);
  }
  assertEquals(readParallaxParams(vector, -1, params()), { tint: 0, lightness: 0, contrast: 1 });
});

Deno.test("applyParallax: OKLab tint toward the horizon, lightness, contrast around 0.75", () => {
  const color: OklabColor = { l: 0.55, a: 0.1, b: 0.05 };
  const horizon: OklabColor = { l: 0.9, a: -0.02, b: -0.03 };
  const out: OklabColor = { l: 0, a: 0, b: 0 };
  assertEquals(
    applyParallax(color, horizon, { tint: 0, lightness: 0, contrast: 1 }, out),
    { l: 0.55, a: 0.1, b: 0.05 },
  );
  applyParallax(color, horizon, { tint: 0.5, lightness: 0, contrast: 1 }, out);
  assertAlmostEquals(out.l, 0.725, 1e-12);
  assertAlmostEquals(out.a, 0.04, 1e-12);
  assertAlmostEquals(out.b, 0.01, 1e-12);
  applyParallax(color, horizon, { tint: 0, lightness: -0.08, contrast: 1 }, out);
  assertAlmostEquals(out.l, 0.47, 1e-12);
  applyParallax(color, horizon, { tint: 0, lightness: 0, contrast: 0.52 }, out);
  assertAlmostEquals(out.l, 0.75 + (0.55 - 0.75) * 0.52, 1e-12);
  // Far layers sit closer to the horizon than near ones (storybook L5 vs L2).
  const vector = encodeStyle(storybookPreset);
  const near = applyParallax(color, horizon, readParallaxParams(vector, 2, params()), {
    l: 0,
    a: 0,
    b: 0,
  });
  const far = applyParallax(color, horizon, readParallaxParams(vector, 5, params()), {
    l: 0,
    a: 0,
    b: 0,
  });
  assertEquals(Math.abs(far.a - horizon.a) < Math.abs(near.a - horizon.a), true);
});
