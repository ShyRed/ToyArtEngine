/**
 * `renderer.pickRect` (M08 §6.1, box selection): candidates whose projected bounds intersect the
 * rectangle, nearest first; drags in any direction; behind the camera and rejected candidates are
 * left out; nothing before the first Frame.
 */

import { assertEquals } from "@std/assert";
import type { EntityId } from "@toyart/core";
import { ProjectionSnapshot } from "../projection.ts";
import type { PickCandidate } from "./pick.ts";
import { pickRectCandidates } from "./pick_rect.ts";
import { box, HEIGHT, snapshotOf, viewAt, WIDTH } from "./test_support.ts";

const all = () => true;

function candidate(id: number, x: number, z: number): PickCandidate {
  return { id: id as EntityId, object: box({ x, y: 0, z }), layer: "props" };
}

// Camera at z = 10 looking down −Z: x = ±3 at z = 0 project to about 37 % / 63 % of the width.
const snapshot = snapshotOf(viewAt({ x: 0, y: 0, z: 10 }));
const left = candidate(1, -3, 0);
const right = candidate(2, 3, 0);
const nearRight = candidate(3, 3, 5);
const behind = candidate(4, 0, 20);

Deno.test("the rectangle selects what it overlaps, nearest first", () => {
  const whole = { x: 0, y: 0, width: WIDTH, height: HEIGHT };
  assertEquals(pickRectCandidates([left, right, nearRight, behind], snapshot, whole, all), [
    3,
    1,
    2,
  ]);
  const rightHalf = { x: WIDTH / 2 + 10, y: 0, width: WIDTH / 2 - 10, height: HEIGHT };
  assertEquals(pickRectCandidates([left, right, nearRight], snapshot, rightHalf, all), [3, 2]);
});

Deno.test("a drag from bottom-right to top-left selects the same", () => {
  const reversed = { x: WIDTH, y: HEIGHT, width: -(WIDTH / 2 - 10), height: -HEIGHT };
  assertEquals(pickRectCandidates([left, right], snapshot, reversed, all), [2]);
});

Deno.test("rejected candidates and an undrawn view select nothing", () => {
  const whole = { x: 0, y: 0, width: WIDTH, height: HEIGHT };
  assertEquals(pickRectCandidates([left, right], snapshot, whole, (c) => c.id !== 1), [2]);
  assertEquals(pickRectCandidates([left], new ProjectionSnapshot(), whole, all), []);
});
