import { assertAlmostEquals, assertEquals } from "@std/assert";
import { blendPose, easeInOutSine } from "./blend.ts";

function poseAt(x: number, y: number, z: number, tx: number, ty: number, tz: number) {
  return { position: { x, y, z }, target: { x: tx, y: ty, z: tz } };
}

Deno.test("blendPose: t = 0 is the from pose, t = 1 exactly the to pose", () => {
  const from = poseAt(0, 10, 20, 0, 0, 0);
  const to = poseAt(10.1, -3.3, 7.7, 1.1, 2.2, 3.3);
  const out = poseAt(0, 0, 0, 0, 0, 0);
  blendPose(out, from, to, 0);
  assertEquals(out, from);
  blendPose(out, from, to, 1);
  assertEquals(out, to);
});

Deno.test("blendPose: eased with easeInOutSine (half way at t = 0.5, slow at both ends)", () => {
  const from = poseAt(0, 0, 0, 0, 0, 0);
  const to = poseAt(10, 0, 0, 0, 0, 10);
  const out = poseAt(0, 0, 0, 0, 0, 0);
  blendPose(out, from, to, 0.5);
  assertAlmostEquals(out.position.x, 5, 1e-12);
  assertAlmostEquals(out.target.z, 5, 1e-12);
  blendPose(out, from, to, 0.1);
  assertAlmostEquals(out.position.x, 10 * (1 - Math.cos(Math.PI * 0.1)) / 2, 1e-12);
  assertEquals(out.position.x < 1, true, "eases in");
});

Deno.test("blendPose: t outside 0..1 is clamped", () => {
  const from = poseAt(0, 0, 0, 0, 0, 0);
  const to = poseAt(4, 4, 4, 4, 4, 4);
  const out = poseAt(9, 9, 9, 9, 9, 9);
  blendPose(out, from, to, -2);
  assertEquals(out, from);
  blendPose(out, from, to, 7);
  assertEquals(out, to);
});

Deno.test("blendPose: out may alias from", () => {
  const from = poseAt(0, 0, 0, 2, 2, 2);
  const to = poseAt(10, 10, 10, 4, 4, 4);
  blendPose(from, from, to, 0.5);
  for (const value of [from.position.x, from.position.y, from.position.z]) {
    assertAlmostEquals(value, 5, 1e-12);
  }
  for (const value of [from.target.x, from.target.y, from.target.z]) {
    assertAlmostEquals(value, 3, 1e-12);
  }
});

Deno.test("easeInOutSine: 0, 0.5, 1 and symmetric", () => {
  assertEquals(easeInOutSine(0), 0);
  assertAlmostEquals(easeInOutSine(0.5), 0.5, 1e-12);
  assertEquals(easeInOutSine(1), 1);
  assertAlmostEquals(easeInOutSine(0.25) + easeInOutSine(0.75), 1, 1e-12);
});
