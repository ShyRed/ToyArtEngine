import { assertAlmostEquals, assertEquals } from "@std/assert";
import { pickActiveZone, selectLoudest, zoneDepthAt, zoneWeightAt } from "./zone_eval.ts";

const origin = { x: 0, y: 0, z: 0 };
const box = { shape: "box" as const, size: { x: 8, y: 4, z: 2 }, falloff: 1 };

Deno.test("box weight: 1 deep inside, smoothstep over the falloff, 0 outside", () => {
  assertEquals(zoneWeightAt(box, origin, null, origin), 1);
  // 0.5 m inside the z border (z half-size 1): t = 0.5 → smoothstep 0.5.
  assertAlmostEquals(zoneWeightAt(box, origin, null, { x: 0, y: 0, z: 0.5 }), 0.5, 1e-12);
  assertEquals(zoneWeightAt(box, origin, null, { x: 0, y: 0, z: 1 }), 0);
  assertEquals(zoneWeightAt(box, origin, null, { x: 5, y: 0, z: 0 }), 0);
  assertEquals(zoneWeightAt({ ...box, falloff: 0 }, origin, null, { x: 0, y: 0, z: 0.99 }), 1);
});

Deno.test("sphere weight uses size.x as the diameter", () => {
  const sphere = { shape: "sphere" as const, size: { x: 10, y: 0, z: 0 }, falloff: 2 };
  assertEquals(zoneDepthAt(sphere, origin, null, { x: 3, y: 0, z: 0 }), 2);
  assertEquals(zoneWeightAt(sphere, origin, null, { x: 3, y: 0, z: 0 }), 1);
  assertEquals(zoneWeightAt(sphere, origin, null, { x: 0, y: 5.1, z: 0 }), 0);
});

Deno.test("box weight follows the zone's rotation", () => {
  // 90° about y: the zone's local x (8 m long) points along world z.
  const s = Math.SQRT1_2;
  const rotation = { x: 0, y: s, z: 0, w: s };
  const point = { x: 0, y: 0, z: 3 };
  assertEquals(zoneWeightAt(box, origin, null, point), 0, "axis-aligned: outside along z");
  assertAlmostEquals(zoneDepthAt(box, origin, rotation, point), 1, 1e-12);
  assertEquals(zoneWeightAt(box, origin, rotation, point), 1);
  assertEquals(zoneWeightAt(box, origin, rotation, { x: 3, y: 0, z: 0 }), 0);
  assertEquals(zoneWeightAt(box, { x: 100, y: 0, z: 100 }, rotation, { x: 100, y: 0, z: 103 }), 1);
});

Deno.test("pickActiveZone: highest priority, then weight, ignoring zero weights", () => {
  assertEquals(pickActiveZone([0, 0], [0, 0], 2), -1);
  assertEquals(pickActiveZone([0, 0, 0], [0.2, 0.9, 0.5], 3), 1);
  assertEquals(pickActiveZone([0, 5, 0], [1, 0.1, 1], 3), 1, "priority beats weight");
  assertEquals(pickActiveZone([9, 0], [0, 0.3], 2), 1, "a zero-weight zone never wins");
  assertEquals(pickActiveZone([0, 0], [0.5, 0.5], 2), 0, "ties pick the lower index");
  assertEquals(pickActiveZone([0, 0, 0], [0.2, 0.9, 1], 2), 1, "only the first count");
});

Deno.test("selectLoudest picks the loudest eligible weights, loudest first", () => {
  const out = new Int32Array(4);
  const weights = [0.1, 0.9, 0, 0.5, 0.7, 0.3, 0.8];
  const eligible = [1, 1, 1, 1, 0, 1, 1];
  assertEquals(selectLoudest(weights, eligible, 7, 4, out), 4);
  assertEquals([...out], [1, 6, 3, 5]);
  assertEquals(selectLoudest([0, 0], [1, 1], 2, 4, out), 0);
});
