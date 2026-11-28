/**
 * PERF-05 gate for debug draw recording (M01 contract: "recording never allocates"; M02 contract
 * §3.6 adds the oriented box, circle and capsule). Runs only with
 * `--v8-flags=--expose-gc,--min-semi-space-size=64`; ignored under plain `deno test`.
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "../testing/allocation_gate.ts";
import { createDebugDraw } from "./debug_draw.ts";

const center = { x: 1.5, y: 2.25, z: -0.75 };
const size = { x: 1.1, y: 2.2, z: 3.3 };
const rotation = { x: 0.1, y: 0.2, z: 0.3, w: Math.sqrt(1 - 0.14) };
const axis = { x: 0.3, y: 0.4, z: 0.5 };

Deno.test({
  name: "recording every debug draw shape, the M02 primitives included, allocates nothing",
  ignore: !canMeasureAllocation,
  async fn() {
    const draw = createDebugDraw({ enabled: true });
    await assertNoAllocation({
      label: "debug draw: 10 of each shape per iteration",
      // 5,000: after 2,000, V8 was still optimizing the mixed shape calls (about 48 B per run).
      warmUp: 5_000,
      iteration: () => {
        for (let i = 0; i < 10; i++) {
          draw.line(center, size, "accent");
          draw.arrow(center, size);
          draw.box(center, size);
          draw.sphere(center, 0.75);
          draw.orientedBox(center, size, rotation);
          draw.circle(center, axis, 1.25);
          draw.capsule(center, rotation, 0.3, 1.8, "#00ff00");
        }
        draw.clear("frame");
      },
    });
  },
});
