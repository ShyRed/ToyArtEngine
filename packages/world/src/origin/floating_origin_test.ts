/**
 * Floating Origin helpers (M13 §6.1, ADR 0088): Recenter targets snap to the 1024 m tile; local and
 * World Positions convert both ways.
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import {
  floatingOriginProblems,
  recenterTarget,
  toLocalPosition,
  toWorldPosition,
} from "./floating_origin.ts";

const ZERO = { x: 0, y: 0, z: 0 };

Deno.test("no Recenter within 1000 m; beyond it the origin snaps to the 1024 m tile", () => {
  assertEquals(recenterTarget(ZERO, { x: 1000, y: 50, z: -1000 }), null);
  assertEquals(recenterTarget(ZERO, { x: 1000.5, y: 50, z: 0 }), { x: 1024, y: 0, z: 0 });
  assertEquals(recenterTarget(ZERO, { x: 20_000, y: 3, z: -20_000 }), {
    x: 20_480,
    y: 0,
    z: -20_480,
  });
  assertEquals(recenterTarget(ZERO, { x: -1_000_000, y: 0, z: 1_000_000 }), {
    x: -1_000_448,
    y: 0,
    z: 1_000_448,
  });
  const origin = { x: 20_480, y: 0, z: -20_480 };
  assertEquals(recenterTarget(origin, { x: 20_000, y: 0, z: -20_000 }), null);
  assertEquals(recenterTarget(ZERO, { x: -600, y: 0, z: 0 }, { threshold: 512 }), {
    x: -1024 + 0,
    y: 0,
    z: 0,
  });
  assertEquals(Object.is(recenterTarget(ZERO, { x: 1001, y: 0, z: -1 })!.z, -0), false);
});

Deno.test("invalid options are listed and rejected", () => {
  assertEquals(floatingOriginProblems({}), []);
  assertEquals(floatingOriginProblems({ tile: 100 }).length, 1);
  assertEquals(floatingOriginProblems({ threshold: 100 }).length, 1);
  assertEquals(floatingOriginProblems({ threshold: -1, tile: 0 }).length, 2);
  assertThrows(() => recenterTarget(ZERO, ZERO, { tile: 1000 }), RangeError);
});

Deno.test("toLocalPosition and toWorldPosition are inverses and write into out", () => {
  const origin = { x: 999_424, y: 0, z: -1024 };
  const world = { x: 1_000_000.25, y: 12.5, z: -1000.75 };
  const out = { x: 0, y: 0, z: 0 };
  const local = toLocalPosition(out, world, origin);
  assertEquals(local === out, true);
  assertEquals(local, { x: 576.25, y: 12.5, z: 23.25 });
  assertEquals(toWorldPosition({ x: 0, y: 0, z: 0 }, local, origin), world);
});
