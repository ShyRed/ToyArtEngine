/**
 * Listener-space math (M14 contract §7.3): yaw rotation, stereo width preserving distance, the
 * degenerate case, 1,000 km World Positions and the pose epsilon.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { ListenerState } from "./listener_pose.ts";
import { listenerYaw, type MutableVec3, toListenerSpace } from "./listener_space.ts";

const out = (): MutableVec3 => ({ x: 0, y: 0, z: 0 });
const ORIGIN = { x: 0, y: 0, z: 0 };
const NORTH = { x: 0, y: 0, z: -1 };

Deno.test("facing −z, world offsets are listener-space offsets", () => {
  const local = toListenerSpace({ x: 3, y: 1, z: -4 }, ORIGIN, NORTH, 1, out());
  assertEquals(local, { x: 3, y: 1, z: -4 });
  assertAlmostEquals(listenerYaw({ x: 0, y: 0, z: -1 }), 0, 1e-12);
  assertAlmostEquals(listenerYaw({ x: 1, y: 0, z: 0 }), Math.PI / 2, 1e-12);
  assertAlmostEquals(Math.abs(listenerYaw({ x: 0, y: 0, z: 1 })), Math.PI, 1e-12);
});

Deno.test("the listener's yaw rotates sources into listener space", () => {
  // Facing +x: a source at +x is ahead, a source at +z is to the right.
  const east = { x: 1, y: 0, z: 0 };
  const ahead = toListenerSpace({ x: 5, y: 0, z: 0 }, ORIGIN, east, 1, out());
  assertAlmostEquals(ahead.x, 0, 1e-12);
  assertAlmostEquals(ahead.z, -5, 1e-12);
  const right = toListenerSpace({ x: 0, y: 0, z: 2 }, ORIGIN, east, 1, out());
  assertAlmostEquals(right.x, 2, 1e-12);
  assertAlmostEquals(right.z, 0, 1e-12);
});

Deno.test("stereo width scales the lateral offset and keeps the distance", () => {
  const source = { x: 3, y: 0, z: -4 };
  const local = toListenerSpace(source, ORIGIN, NORTH, 0.5, out());
  assertAlmostEquals(Math.hypot(local.x, local.y, local.z), 5, 1e-12);
  assert(local.x > 0 && local.x < 3, "narrower");
  assertAlmostEquals(local.x / -local.z, 1.5 / 4, 1e-12);
  const lateral = toListenerSpace({ x: 7, y: 0, z: 0 }, ORIGIN, NORTH, 0, out());
  assertEquals(lateral, { x: 0, y: 0, z: -7 });
});

Deno.test("1,000 km World Positions keep centimetre precision", () => {
  const listener = { x: 1_000_000.25, y: 12.5, z: -1_000_000.75 };
  const source = { x: 1_000_003.26, y: 12.5, z: -1_000_004.75 };
  const local = toListenerSpace(source, listener, NORTH, 1, out());
  assertAlmostEquals(local.x, 3.01, 1e-6);
  assertAlmostEquals(local.z, -4, 1e-6);
  // After the float32 write the panner still sees centimetres.
  assertAlmostEquals(Math.fround(local.x), 3.01, 1e-6);
});

Deno.test("the listener pose normalizes forward and reports movement past the epsilon", () => {
  const state = new ListenerState();
  state.set({ position: { x: 10, y: 0, z: 0 }, forward: { x: 0, y: 0.5, z: -2 } });
  assertEquals(state.forward, { x: 0, y: 0, z: -1 });
  assert(state.moved);
  state.moved = false;
  state.set({ position: { x: 10.005, y: 0, z: 0 }, forward: { x: 0, y: 0, z: -1 } });
  assertEquals(state.moved, false, "5 mm is below the epsilon");
  state.set({ position: { x: 10.02, y: 0, z: 0 }, forward: { x: 0, y: 0, z: -1 } });
  assert(state.moved);
  state.moved = false;
  state.set({ position: { x: 10.02, y: 0, z: 0 }, forward: { x: 0, y: 0, z: 0 } });
  assertEquals(state.forward, { x: 0, y: 0, z: -1 }, "degenerate forward is −z");
  state.setStereoWidth(0.5);
  assert(state.moved);
});
