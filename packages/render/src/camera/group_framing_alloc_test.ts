/**
 * PERF-05 allocation gate for the Group Camera framing (M20 invariant 7): `frameGroup` over four
 * Players, below and at the limit (anchor subset search), allocates nothing once `out` is sized.
 * Runs only under `deno task test:alloc` (`--expose-gc`).
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import {
  createGroupFraming,
  frameGroup,
  type GroupFramingSettings,
  type GroupFramingTarget,
  type GroupFramingView,
} from "./group_framing.ts";

const VIEW: GroupFramingView = {
  yawDeg: 15,
  pitchDeg: 40,
  verticalFovDeg: 22,
  aspect: 16 / 9,
  baseDistance: 20,
};
const SETTINGS: GroupFramingSettings = {
  minDistance: 0,
  maxDistance: 36,
  margin: 0.18,
  progress: { x: 1, y: 0, z: 0 },
};

Deno.test({
  name: "frameGroup does not allocate (four Players, inside and past the limit)",
  ignore: !canMeasureAllocation,
  async fn() {
    const near: GroupFramingTarget[] = [0, 1, 2, 3].map((slot) => ({
      position: { x: slot * 2, y: 0, z: slot },
      weight: 1,
      slot,
    }));
    const far: GroupFramingTarget[] = [0, 1, 2, 3].map((slot) => ({
      position: { x: slot * 25, y: 0, z: slot * 3 },
      weight: 1,
      slot,
    }));
    const out = createGroupFraming();
    frameGroup(far, VIEW, SETTINGS, out);
    let limits = 0;
    await assertNoAllocation({
      label: "frameGroup × 2 (inside the limit, at the limit)",
      warmUp: 2_000,
      iterations: 1_000,
      iteration: () => {
        if (frameGroup(near, VIEW, SETTINGS, out).atLimit) limits++;
        if (!frameGroup(far, VIEW, SETTINGS, out).atLimit) limits = -1000;
      },
    });
    if (limits !== 0) throw new Error("the far group reaches the limit, the near one does not");
  },
});
