import { assertAlmostEquals, assertEquals } from "@std/assert";
import type { Vec3 } from "@toyart/core";
import type { StylePreset } from "@toyart/style";
import { keyLightDirection, selectNearestLights } from "./light_params.ts";

/** The Diorama key light from the M01 contract §4 table. */
const dioramaKey: StylePreset["lighting"]["key"] = {
  color: "#FFF0D9",
  intensity: 2.2,
  elevationDeg: 55,
  azimuthDeg: 35,
  space: "camera",
};

const cos55 = Math.cos(55 * Math.PI / 180);
const sin55 = Math.sin(55 * Math.PI / 180);
const cos35 = Math.cos(35 * Math.PI / 180);
const sin35 = Math.sin(35 * Math.PI / 180);

function assertVec(actual: Vec3, expected: Vec3) {
  assertAlmostEquals(actual.x, expected.x, 1e-12);
  assertAlmostEquals(actual.y, expected.y, 1e-12);
  assertAlmostEquals(actual.z, expected.z, 1e-12);
}

Deno.test("keyLightDirection: Diorama at camera yaw 0 lights from the upper left, on the viewer side", () => {
  const out = { x: 0, y: 0, z: 0 };
  const result = keyLightDirection(out, dioramaKey, 0);
  assertEquals(result, out);
  // The camera looks toward -Z: backward = +Z, left = -X.
  assertVec(out, { x: -cos55 * sin35, y: sin55, z: cos55 * cos35 });
  assertAlmostEquals(out.x, -0.32898992, 1e-6);
  assertAlmostEquals(out.y, 0.81915204, 1e-6);
  assertAlmostEquals(out.z, 0.46984631, 1e-6);
  assertAlmostEquals(Math.hypot(out.x, out.y, out.z), 1, 1e-12);
});

Deno.test("keyLightDirection: Diorama at camera yaw 90 turns with the camera", () => {
  const out = { x: 0, y: 0, z: 0 };
  keyLightDirection(out, dioramaKey, 90);
  // The camera looks toward -X: backward = +X, left = +Z.
  assertVec(out, { x: cos55 * cos35, y: sin55, z: cos55 * sin35 });
});

Deno.test("keyLightDirection: space world ignores the camera yaw", () => {
  const world = { ...dioramaKey, space: "world" as const };
  const at0 = keyLightDirection({ x: 0, y: 0, z: 0 }, world, 0);
  const at90 = keyLightDirection({ x: 0, y: 0, z: 0 }, world, 90);
  assertVec(at90, at0);
});

Deno.test("keyLightDirection: a missing space means camera space", () => {
  const { space: _space, ...noSpace } = dioramaKey;
  const out = keyLightDirection({ x: 0, y: 0, z: 0 }, noSpace, 90);
  assertVec(out, { x: cos55 * cos35, y: sin55, z: cos55 * sin35 });
});

Deno.test("keyLightDirection: azimuth 180 puts the light behind the scene, away from the camera", () => {
  const out = keyLightDirection(
    { x: 0, y: 0, z: 0 },
    { ...dioramaKey, elevationDeg: 0, azimuthDeg: 180 },
    0,
  );
  assertVec(out, { x: 0, y: 0, z: -1 });
});

function positionsAlongX(...xs: number[]): Vec3[] {
  return xs.map((x) => ({ x, y: 0, z: 0 }));
}

const ORIGIN = { x: 0, y: 0, z: 0 };

Deno.test("selectNearestLights: returns the nearest indices, nearest first", () => {
  const out = new Int32Array(8);
  const count = selectNearestLights(out, positionsAlongX(10, -1, 5, 2, -20), ORIGIN, 3);
  assertEquals(count, 3);
  assertEquals([...out.subarray(0, count)], [1, 3, 2]);
});

Deno.test("selectNearestLights: ties keep the lower index first", () => {
  const out = new Int32Array(4);
  const count = selectNearestLights(out, positionsAlongX(3, -2, 2, -3, 2), ORIGIN, 4);
  assertEquals(count, 4);
  assertEquals([...out.subarray(0, count)], [1, 2, 4, 0]);
});

Deno.test("selectNearestLights: the count is limited by max, out.length and the positions", () => {
  const positions = positionsAlongX(4, 3, 2, 1);
  assertEquals(selectNearestLights(new Int32Array(8), positions, ORIGIN, 8), 4);
  const small = new Int32Array(2);
  assertEquals(selectNearestLights(small, positions, ORIGIN, 8), 2);
  assertEquals([...small], [3, 2]);
  assertEquals(selectNearestLights(new Int32Array(8), positions, ORIGIN, 0), 0);
  assertEquals(selectNearestLights(new Int32Array(8), [], ORIGIN, 4), 0);
});

Deno.test("selectNearestLights: max 1 picks the single nearest light (low quality)", () => {
  const out = new Int32Array(1);
  const count = selectNearestLights(out, positionsAlongX(5, 1, 1, 0.5, 9), ORIGIN, 1);
  assertEquals(count, 1);
  assertEquals(out[0], 3);
});

Deno.test("selectNearestLights: measures 3D distance to the target", () => {
  const out = new Int32Array(2);
  const positions = [{ x: 0, y: 10, z: 0 }, { x: 4, y: 0, z: 4 }, { x: 0, y: 0, z: 9 }];
  const count = selectNearestLights(out, positions, { x: 0, y: 0, z: 1 }, 2);
  assertEquals([...out.subarray(0, count)], [1, 2]);
});
