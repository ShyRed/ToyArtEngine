/**
 * PERF-05 allocation gate for the Style Vector blend math (M03 contract §16.6): `lerpMasked`,
 * `weightedMean` and the previous/current `lerpVectors` allocate nothing. Runs only under
 * `deno task test:alloc` (`--expose-gc`).
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { dioramaPreset } from "../presets/diorama.ts";
import { storybookPreset } from "../presets/storybook.ts";
import { clampWeights, lerpMasked, lerpVectors, weightedMean } from "./blend_vectors.ts";
import { encodeStyle } from "./encode_style.ts";
import { STYLE_LAYOUT } from "./style_layout.ts";

Deno.test({
  name: "lerpMasked, weightedMean and lerpVectors do not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const d = encodeStyle(dioramaPreset);
    const s = encodeStyle(storybookPreset);
    const vectors = [d, s];
    const weights = [0.7, 0.3];
    const out = new Float64Array(STYLE_LAYOUT.size);
    const mask = new Uint8Array(STYLE_LAYOUT.size);
    for (let i = 0; i < mask.length; i += 3) mask[i] = 1;
    const t = new Float64Array([0.25]);
    await assertNoAllocation({
      label: "blend math over the shipped presets",
      warmUp: 2_000,
      iteration: () => {
        weightedMean(out, vectors, weights);
        lerpMasked(out, s, t, mask);
        lerpVectors(out, d, s, t);
        clampWeights(out);
      },
    });
  },
});
