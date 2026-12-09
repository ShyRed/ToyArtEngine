import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  IMPOSTOR_GRID,
  impostorViewDirection,
  type ImpostorViewPair,
  impostorViews,
} from "./impostor_views.ts";

const pair = (): ImpostorViewPair => ({ first: -1, second: -1, blend: -1 });

Deno.test("impostorViews: every baked direction maps back to its own cell with no blend", () => {
  const direction = { x: 0, y: 0, z: 0 };
  for (let cell = 0; cell < IMPOSTOR_GRID * IMPOSTOR_GRID; cell++) {
    impostorViewDirection(cell, direction);
    assertAlmostEquals(Math.hypot(direction.x, direction.y, direction.z), 1, 1e-9);
    assert(direction.y >= 0);
    const views = impostorViews(direction, pair());
    assertEquals(views.first, cell);
    assertAlmostEquals(views.blend, 0, 1e-9);
  }
});

Deno.test("impostorViews: straight down the cells' seam blends two neighbours half and half", () => {
  const a = impostorViewDirection(3 * IMPOSTOR_GRID + 3, { x: 0, y: 0, z: 0 });
  const b = impostorViewDirection(3 * IMPOSTOR_GRID + 4, { x: 0, y: 0, z: 0 });
  // Grid positions are linear in the octahedral coordinates, so their midpoint is the seam.
  const sumA = Math.abs(a.x) + a.y + Math.abs(a.z);
  const sumB = Math.abs(b.x) + b.y + Math.abs(b.z);
  const mid = {
    x: (a.x / sumA + b.x / sumB) / 2,
    y: (a.y / sumA + b.y / sumB) / 2,
    z: (a.z / sumA + b.z / sumB) / 2,
  };
  const views = impostorViews(mid, pair());
  assertEquals(new Set([views.first, views.second]), new Set([27, 28]));
  assertAlmostEquals(views.blend, 0.5, 1e-9);
});

Deno.test("impostorViews: the blend moves continuously across a cell seam", () => {
  const out = pair();
  let previousSecondWeight = -1;
  // Sweep along the u axis through cells of row 3: the weight of the right-hand cell rises.
  for (let step = 0; step <= 10; step++) {
    const t = step / 10;
    const a = impostorViewDirection(3 * IMPOSTOR_GRID + 3, { x: 0, y: 0, z: 0 });
    const b = impostorViewDirection(3 * IMPOSTOR_GRID + 4, { x: 0, y: 0, z: 0 });
    const sumA = Math.abs(a.x) + a.y + Math.abs(a.z);
    const sumB = Math.abs(b.x) + b.y + Math.abs(b.z);
    const direction = {
      x: a.x / sumA * (1 - t) + b.x / sumB * t,
      y: a.y / sumA * (1 - t) + b.y / sumB * t,
      z: a.z / sumA * (1 - t) + b.z / sumB * t,
    };
    impostorViews(direction, out);
    const rightWeight = out.first === 28 ? 1 - out.blend : out.second === 28 ? out.blend : 0;
    assertAlmostEquals(rightWeight, t, 1e-9);
    assert(rightWeight >= previousSecondWeight);
    previousSecondWeight = rightWeight;
  }
});

Deno.test("impostorViews: a direction below the horizon is clamped onto it", () => {
  const below = impostorViews({ x: 1, y: -0.5, z: 0 }, pair());
  const level = impostorViews({ x: 1, y: 0, z: 0 }, pair());
  assertEquals(below, level);
});
