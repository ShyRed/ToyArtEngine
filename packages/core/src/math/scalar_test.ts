import { assertAlmostEquals, assertEquals } from "@std/assert";
import { clamp, damp, degToRad, inverseLerp, lerp, radToDeg, remap, wrapAngle } from "./scalar.ts";

Deno.test("clamp, lerp, inverseLerp and remap", () => {
  assertEquals(clamp(5, 0, 3), 3);
  assertEquals(clamp(-1, 0, 3), 0);
  assertEquals(clamp(2, 0, 3), 2);
  assertEquals(lerp(2, 4, 0.5), 3);
  assertEquals(lerp(2, 4, 2), 6);
  assertEquals(inverseLerp(2, 4, 3), 0.5);
  assertEquals(inverseLerp(2, 2, 3), 0);
  assertEquals(remap(5, 0, 10, 100, 200), 150);
});

Deno.test("damp approaches the target independent of how dt is split", () => {
  const once = damp(0, 10, 4, 0.5);
  const twice = damp(damp(0, 10, 4, 0.25), 10, 4, 0.25);
  assertAlmostEquals(once, twice, 1e-12);
  assertEquals(damp(3, 10, 4, 0), 3);
});

Deno.test("angle conversions and wrapAngle to (-PI, PI]", () => {
  assertAlmostEquals(degToRad(180), Math.PI);
  assertAlmostEquals(radToDeg(Math.PI / 2), 90);
  assertEquals(wrapAngle(Math.PI), Math.PI);
  assertEquals(wrapAngle(-Math.PI), Math.PI);
  assertAlmostEquals(wrapAngle(3 * Math.PI / 2), -Math.PI / 2);
  assertAlmostEquals(wrapAngle(-5 * Math.PI / 2), -Math.PI / 2);
  assertEquals(wrapAngle(0.5), 0.5);
});
