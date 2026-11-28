import { assertAlmostEquals, assertEquals } from "@std/assert";
import { zoneDepth, type ZoneShape, zoneWeight } from "./zone_weight.ts";

const center = { x: 10, y: 0, z: 0 };
const box: ZoneShape = { shape: "box", size: { x: 16, y: 10, z: 16 }, falloff: 8, weight: 1 };
const sphere: ZoneShape = { shape: "sphere", size: { x: 5, y: 0, z: 0 }, falloff: 2, weight: 0.5 };

function at(x: number, y = 0, z = 0) {
  return { x, y, z };
}

Deno.test("box depth is the smallest distance to a face; sphere depth is radius minus distance", () => {
  assertEquals(zoneDepth(box, center, center), 5); // y half-extent 5 is the nearest face
  assertEquals(zoneDepth(box, center, at(16)), 2);
  assertEquals(zoneDepth(box, center, at(20)), -2);
  assertEquals(zoneDepth(sphere, center, at(13)), 2);
  assertEquals(zoneDepth(sphere, center, at(10, 4, 3)), 0);
});

Deno.test("negative size components count as 0", () => {
  const flat: ZoneShape = { ...box, size: { x: -4, y: 10, z: 16 } };
  assertEquals(zoneWeight(flat, center, center), 0);
  assertEquals(zoneWeight({ ...sphere, size: { x: -1, y: 0, z: 0 } }, center, center), 0);
});

Deno.test("weight = zone.weight * smoothstep(0, falloff, depth); outside is 0", () => {
  const wide: ZoneShape = { shape: "box", size: { x: 40, y: 40, z: 40 }, falloff: 8, weight: 1 };
  assertEquals(zoneWeight(wide, center, at(31)), 0, "outside");
  assertEquals(zoneWeight(wide, center, at(30)), 0, "border");
  assertAlmostEquals(zoneWeight(wide, center, at(26)), 0.5, 1e-12, "half the falloff deep");
  assertEquals(zoneWeight(wide, center, at(22)), 1, "falloff deep");
  assertEquals(zoneWeight(wide, center, center), 1);
  assertAlmostEquals(zoneWeight(sphere, center, at(14)), 0.5 * 0.5, 1e-12);
});

Deno.test("falloff 0 is a hard edge: weight inside, 0 on the border and outside", () => {
  const hard: ZoneShape = { ...box, falloff: 0, weight: 0.8 };
  assertEquals(zoneWeight(hard, center, at(17.99)), 0.8);
  assertEquals(zoneWeight(hard, center, at(18)), 0);
  assertEquals(zoneWeight(hard, center, at(25)), 0);
});
