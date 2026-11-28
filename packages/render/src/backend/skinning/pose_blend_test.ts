/**
 * Pose blending helpers (ANI-05, M04 §12.6 step 3) and the keyframe sampler: weighted
 * accumulation with sign-aligned quaternions, override lerp, additive deltas, key lookup with a
 * cached index, LINEAR / STEP sampling and the quaternion shortest path.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import {
  findKey,
  sampleTrack,
  TARGET_POSITION,
  TARGET_QUATERNION,
  type TrackBinding,
} from "./clip_tracks.ts";
import {
  accumulate,
  accumulateQuat,
  addRotation,
  addScale,
  addTranslation,
  lerpInto,
  nlerpInto,
  normalizeQuat,
} from "./pose_blend.ts";
import { SampleArgs } from "./sample_args.ts";

/** A SampleArgs holder with the given doubles (others keep their initial values). */
function args(values: Partial<Pick<SampleArgs, "time" | "weight" | "blend">>): SampleArgs {
  return Object.assign(new SampleArgs(), values);
}

function track(
  target: number,
  times: number[],
  values: number[],
  stride: number,
  step = false,
): TrackBinding {
  return {
    target,
    bone: 0,
    channel: -1,
    times: new Float32Array(times),
    values: new Float32Array(values),
    stride,
    step,
    first: new Float32Array(values.slice(0, stride)),
  };
}

Deno.test("findKey: before, between, after, cached hit, cached next and binary search", () => {
  const times = new Float32Array([0, 0.5, 1, 1.5, 2]);
  assertEquals(findKey(times, -1, 0), 0);
  assertEquals(findKey(times, 0.75, 0), 1);
  assertEquals(findKey(times, 0.75, 1), 1);
  assertEquals(findKey(times, 1.2, 1), 2, "the next key from the cache");
  assertEquals(findKey(times, 1.9, 0), 3, "binary search on a miss");
  assertEquals(findKey(times, 5, 2), 4);
});

Deno.test("sampleTrack: LINEAR lerps vectors, STEP holds the key", () => {
  const out = new Float32Array(3);
  const linear = track(TARGET_POSITION, [0, 1], [0, 0, 0, 2, 4, 6], 3);
  sampleTrack(linear, args({ time: 0.25 }), 0, out, 0);
  assertEquals([...out], [0.5, 1, 1.5]);
  const step = track(TARGET_POSITION, [0, 1], [0, 0, 0, 2, 4, 6], 3, true);
  sampleTrack(step, args({ time: 0.9 }), 0, out, 0);
  assertEquals([...out], [0, 0, 0]);
  sampleTrack(linear, args({ time: 3 }), 1, out, 0);
  assertEquals([...out], [2, 4, 6], "after the last key");
});

Deno.test("sampleTrack: quaternions take the shortest path and stay normalized", () => {
  const out = new Float32Array(4);
  // q and -q are the same rotation: the halfway point must be q, not a zero-length mix.
  const q = track(TARGET_QUATERNION, [0, 1], [0, 0, 0, 1, 0, 0, 0, -1], 4);
  sampleTrack(q, args({ time: 0.5 }), 0, out, 0);
  assertAlmostEquals(Math.abs(out[3]), 1, 1e-6);
  const s = Math.SQRT1_2;
  const turn = track(TARGET_QUATERNION, [0, 1], [0, 0, 0, 1, 0, s, 0, s], 4);
  sampleTrack(turn, args({ time: 0.5 }), 0, out, 0);
  assertAlmostEquals(Math.hypot(out[0], out[1], out[2], out[3]), 1, 1e-6);
  assertAlmostEquals(out[1], Math.sin(Math.PI / 8), 1e-2);
});

Deno.test("accumulate, accumulateQuat (sign-aligned) and normalizeQuat average poses by weight", () => {
  const acc = new Float32Array(3);
  accumulate(acc, 0, new Float32Array([2, 0, 0]), 0, args({ weight: 0.25 }), 3);
  accumulate(acc, 0, new Float32Array([0, 4, 0]), 0, args({ weight: 0.75 }), 3);
  assertEquals([...acc], [0.5, 3, 0]);
  const reference = new Float32Array([0, 0, 0, 1]);
  const q = new Float32Array(4);
  accumulateQuat(q, 0, new Float32Array([0, 0, 0, 1]), 0, args({ weight: 0.5 }), reference, 0);
  accumulateQuat(q, 0, new Float32Array([0, 0, 0, -1]), 0, args({ weight: 0.5 }), reference, 0);
  normalizeQuat(q, 0, reference, 0);
  assertEquals([...q], [0, 0, 0, 1], "q and -q never cancel out");
  const empty = new Float32Array(4);
  normalizeQuat(empty, 0, reference, 0);
  assertEquals([...empty], [0, 0, 0, 1], "a zero sum takes the fallback");
});

Deno.test("override blending lerps vectors and nlerps rotations by the layer weight", () => {
  const pose = new Float32Array([0, 0, 0]);
  lerpInto(pose, 0, new Float32Array([2, 2, 2]), 0, args({ blend: 0.5 }), 3);
  assertEquals([...pose], [1, 1, 1]);
  const rotation = new Float32Array([0, 0, 0, 1]);
  nlerpInto(rotation, 0, new Float32Array([0, 1, 0, 0]), 0, args({ blend: 1 }));
  assertAlmostEquals(rotation[1], 1, 1e-6);
});

Deno.test("additive deltas: translation difference, scale ratio and q0⁻¹·q rotation, by weight", () => {
  const t = new Float32Array([1, 1, 1]);
  addTranslation(
    t,
    0,
    new Float32Array([3, 1, 1]),
    new Float32Array([1, 1, 1]),
    args({ weight: 0.5 }),
  );
  assertEquals([...t], [2, 1, 1]);
  const s = new Float32Array([2, 2, 2]);
  addScale(s, 0, new Float32Array([1.5, 1, 1]), new Float32Array([1, 1, 1]), args({ weight: 1 }));
  assertEquals([...s], [3, 2, 2]);
  const r = new Float32Array([0, 0, 0, 1]);
  const half = Math.SQRT1_2;
  // first = 90° about Y, sample = 180° about Y: the delta is 90° about Y.
  addRotation(
    r,
    0,
    new Float32Array([0, 1, 0, 0]),
    new Float32Array([0, half, 0, half]),
    args({ weight: 1 }),
  );
  assertAlmostEquals(r[1], half, 1e-6);
  assertAlmostEquals(r[3], half, 1e-6);
});
