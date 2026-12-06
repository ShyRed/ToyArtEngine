/**
 * Steering functions (M16 contract §9): seek, flee, arrive and the seeded wander, pure and on the
 * XZ plane (`out.y` is world z).
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { SeededRandom } from "@toyart/core";
import { arrive, flee, seek, wander } from "./steering.ts";

const ORIGIN = { x: 0, y: 5, z: 0 };

Deno.test("seek and flee point toward and away from the target at the given speed", () => {
  const out = { x: 9, y: 9 };
  seek(out, ORIGIN, { x: 3, y: 0, z: 4 }, { speed: 0.5 });
  assertAlmostEquals(out.x, 0.3);
  assertAlmostEquals(out.y, 0.4);
  flee(out, ORIGIN, { x: 3, y: 0, z: 4 }, { speed: 1 });
  assertAlmostEquals(out.x, -0.6);
  assertAlmostEquals(out.y, -0.8);
  seek(out, ORIGIN, ORIGIN, { speed: 1 });
  assertEquals(out, { x: 0, y: 0 });
});

Deno.test("arrive slows inside the slow radius and stops inside the arrive radius", () => {
  const out = { x: 0, y: 0 };
  const params = { speed: 1, slowRadiusM: 2, arriveRadiusM: 0.5 };
  arrive(out, ORIGIN, { x: 10, y: 0, z: 0 }, params);
  assertAlmostEquals(out.x, 1);
  arrive(out, ORIGIN, { x: 1, y: 0, z: 0 }, params);
  assertAlmostEquals(out.x, 0.5);
  arrive(out, ORIGIN, { x: 0.4, y: 0, z: 0 }, params);
  assertEquals(out, { x: 0, y: 0 });
});

Deno.test("wander is seeded, keeps its speed and turns back toward home at the leash", () => {
  const walk = (seed: number) => {
    const random = new SeededRandom(seed);
    const out = { x: 0, y: 0 };
    let heading = 0;
    const headings: number[] = [];
    for (let i = 0; i < 20; i++) {
      wander(out, ORIGIN, ORIGIN, { speed: 0.6, random, jitterRad: 0.4, headingRad: heading });
      assertAlmostEquals(Math.hypot(out.x, out.y), 0.6);
      heading = Math.atan2(out.y, out.x);
      headings.push(heading);
    }
    return headings;
  };
  assertEquals(walk(7), walk(7));
  assert(walk(7).some((value, i) => value !== walk(8)[i]));
  const out = { x: 0, y: 0 };
  wander(out, { x: 20, y: 0, z: 0 }, ORIGIN, {
    speed: 1,
    random: new SeededRandom(1),
    jitterRad: 0.5,
    headingRad: 0,
    leashM: 6,
  });
  assertAlmostEquals(out.x, -1, 1e-9);
});
