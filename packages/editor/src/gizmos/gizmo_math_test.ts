/**
 * Gizmo math (M08 §7): snapping, axis drags, plane drags (null when parallel), ring angles, the
 * 2.5D axis lock, and the projected layout and handle hit test.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import {
  axisDragDistance,
  gizmoAxesFor,
  planeDragDelta,
  type Ray,
  ringDragAngle,
  snap,
} from "./gizmo_math.ts";
import { gizmoLayout, hitHandle } from "./gizmo_layout.ts";
import { GIZMO_HANDLE_PX, GIZMO_RING_SEGMENTS, MOVE_SNAP_M } from "./snapping.ts";

/** A ray from a camera at (0, 10, 10) through the ground point (x, 0, z). */
function rayTo(x: number, z: number): Ray {
  const origin = { x: 0, y: 10, z: 10 };
  return { origin, direction: { x: x - origin.x, y: -origin.y, z: z - origin.z } };
}

Deno.test("snap rounds to the step, keeps the value for step <= 0, never returns -0", () => {
  assertEquals(snap(0.3, 0.25), 0.25);
  assertEquals(snap(0.38, 0.25), 0.5);
  assertEquals(snap(0.1 * 3, 0.1), 0.3);
  assertEquals(snap(7, 0), 7);
  assertEquals(Object.is(snap(-0.01, 0.25), -0), false);
  assertEquals(snap(22, 15), 15);
});

Deno.test("axisDragDistance measures along the axis between two rays", () => {
  const origin = { x: 0, y: 0, z: 0 };
  assertAlmostEquals(axisDragDistance(rayTo(0, 0), rayTo(2, 0), origin, { x: 1, y: 0, z: 0 }), 2);
  assertAlmostEquals(axisDragDistance(rayTo(0, 0), rayTo(0, -3), origin, { x: 0, y: 0, z: 2 }), -3);
  // A ray along the axis itself is parallel: no movement.
  const along: Ray = { origin: { x: -5, y: 0, z: 0 }, direction: { x: 1, y: 0, z: 0 } };
  assertEquals(axisDragDistance(along, along, origin, { x: 1, y: 0, z: 0 }), 0);
});

Deno.test("planeDragDelta is the hit difference on the plane, null when parallel", () => {
  const delta = planeDragDelta(rayTo(1, 1), rayTo(3, -2), { x: 0, y: 0, z: 0 }, {
    x: 0,
    y: 1,
    z: 0,
  });
  assertAlmostEquals(delta!.x, 2);
  assertAlmostEquals(delta!.y, 0);
  assertAlmostEquals(delta!.z, -3);
  const flat: Ray = { origin: { x: 0, y: 1, z: 0 }, direction: { x: 1, y: 0, z: 0 } };
  assertEquals(planeDragDelta(flat, flat, { x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }), null);
});

Deno.test("ringDragAngle is signed around the axis", () => {
  const origin = { x: 0, y: 0, z: 0 };
  const up = { x: 0, y: 1, z: 0 };
  // From +X to -Z is +90 degrees around +Y (right-handed).
  assertAlmostEquals(ringDragAngle(rayTo(5, 0), rayTo(0, -5), origin, up), 90, 1e-9);
  assertAlmostEquals(ringDragAngle(rayTo(0, -5), rayTo(5, 0), origin, up), -90, 1e-9);
});

Deno.test("the 2.5D axis lock follows the Perspective", () => {
  assertEquals(gizmoAxesFor("sideScroller"), {
    move: ["x", "y"],
    rotate: ["z"],
    scale: ["x", "y"],
  });
  assertEquals(gizmoAxesFor("topDown").move, ["x", "z"]);
  assertEquals(gizmoAxesFor("topDown").rotate, ["y"]);
  assertEquals(gizmoAxesFor("full3d").rotate, ["x", "y", "z"]);
});

Deno.test("the layout projects handles of the handle size and hit-tests them", () => {
  // An orthographic-like projection: 50 px per metre, y up on screen.
  const project = (p: { x: number; y: number; z: number }) => ({
    x: 400 + p.x * 50 + p.z * 10,
    y: 300 - p.y * 50,
  });
  const move = gizmoLayout("move", { x: 0, y: 0, z: 0 }, ["x", "y"], project)!;
  assertEquals(move.handles.map((handle) => handle.id), ["move-x", "move-y", "move-plane"]);
  assertAlmostEquals(move.handleLength, GIZMO_HANDLE_PX / 50);
  assertEquals(hitHandle(move, { x: 400 + GIZMO_HANDLE_PX - 2, y: 301 })?.id, "move-x");
  assertEquals(hitHandle(move, { x: 401, y: 299 })?.id, "move-plane");
  assertEquals(hitHandle(move, { x: 100, y: 100 }), null);
  const rotate = gizmoLayout("rotate", { x: 0, y: 0, z: 0 }, ["z"], project)!;
  assertEquals(rotate.handles[0].points.length, GIZMO_RING_SEGMENTS + 1);
  assertEquals(gizmoLayout("select", { x: 0, y: 0, z: 0 }, ["x"], project), null);
  assertEquals(MOVE_SNAP_M, 0.25);
});
