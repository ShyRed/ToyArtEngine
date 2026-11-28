/**
 * The lane-locked move on real Rapier (PHY-08, invariant P5, M02 exit criterion; contract §5.3):
 * lane-aligned geometry behaves as without the lock, a wall yawed about Y stops a Z-locked
 * character at the exact lane without tunneling, and a circling path carries it in its lane.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { Perspective } from "@toyart/core";
import { type PhysicsTestBlock, physicsTestCharacterScene } from "../testing/character_scene.ts";

const FLOOR: PhysicsTestBlock = { position: { x: 10, y: -0.5, z: 0 }, size: { x: 60, y: 1, z: 8 } };

/** Floor, a 1 m high 45° ramp (rotated about Z), a plateau, a 0.3 m step and an end wall. */
const LANE_COURSE: PhysicsTestBlock[] = [
  FLOOR,
  {
    position: { x: 2.5 + Math.SQRT1_2 * 0.25, y: 0.5 - Math.SQRT1_2 * 0.25, z: 0 },
    size: { x: Math.SQRT2, y: 0.5, z: 8 },
    rotationDeg: { x: 0, y: 0, z: 45 },
  },
  { position: { x: 5, y: 0.5, z: 0 }, size: { x: 4, y: 1, z: 8 } },
  { position: { x: 9.25, y: 0.65, z: 0 }, size: { x: 4.5, y: 1.3, z: 8 } },
  { position: { x: 12, y: 3, z: 0 }, size: { x: 1, y: 6, z: 8 } },
];

/** Walks a thirdPerson character +X over the course and returns its x/y trajectory. */
async function trajectory(perspective: Perspective) {
  const scene = await physicsTestCharacterScene({
    perspective,
    blocks: LANE_COURSE,
    characters: [{
      position: { x: 0, y: 0.51, z: 0.3 },
      controller: { movement: { mode: "thirdPerson" } },
    }],
  });
  const player = scene.characters[0]!;
  player.characterIntent!.move.x = 1;
  const points: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i < 240; i++) {
    scene.step(1);
    const p = player.transform!.position;
    points.push({ x: p.x, y: p.y, z: p.z });
  }
  const clamped = scene.moves.some((move) => move.laneClamped);
  scene.dispose();
  return { points, clamped };
}

Deno.test("lane-aligned ramps, steps and walls behave as without the lock", async () => {
  const locked = await trajectory("sideScroller");
  const free = await trajectory("full3d");
  assertEquals(locked.clamped, false);
  let maxDx = 0;
  let maxDy = 0;
  for (let i = 0; i < locked.points.length; i++) {
    const a = locked.points[i]!;
    const b = free.points[i]!;
    assertEquals(a.z, 0.3, `Tick ${i}`);
    maxDx = Math.max(maxDx, Math.abs(a.x - b.x));
    maxDy = Math.max(maxDy, Math.abs(a.y - b.y));
  }
  // Rapier's f32 contact noise lets the free character drift by < 1 mm in Z; it never matters more.
  assert(maxDx < 0.01 && maxDy < 0.01, `differences x ${maxDx}, y ${maxDy}`);
  const end = locked.points.at(-1)!;
  assertAlmostEquals(end.y - 0.5, 1.3, 0.03, "climbed the ramp and the step");
  assert(end.x > 11 && end.x < 11.5 - 0.29, `stopped at the end wall: ${end.x}`);
});

Deno.test("a platformer character pushing +X into a wall yawed 30° for 600 Ticks: transform.z === lane exactly every Tick and it never passes the wall", async () => {
  const yaw = 30 * Math.PI / 180;
  const half = 0.5;
  const center = { x: 3, y: 2, z: 0 };
  const scene = await physicsTestCharacterScene({
    perspective: "sideScroller",
    blocks: [FLOOR, {
      position: center,
      size: { x: 2 * half, y: 4, z: 6 },
      rotationDeg: { x: 0, y: 30, z: 0 },
    }],
    characters: [{ position: { x: 0, y: 0.51, z: 0.3 } }],
  });
  const player = scene.characters[0]!;
  player.characterIntent!.move.x = 1;
  // The wall's -X face: normal (-cos, 0, sin) through center + R·(-half, 0, 0).
  const normal = { x: -Math.cos(yaw), z: Math.sin(yaw) };
  const face = { x: center.x - half * Math.cos(yaw), z: center.z + half * Math.sin(yaw) };
  let closest = Infinity;
  let stoppedAt = 0;
  for (let i = 0; i < 600; i++) {
    scene.step(1);
    const p = player.transform!.position;
    assertEquals(p.z, 0.3, `Tick ${i}`);
    const distance = (p.x - face.x) * normal.x + (p.z - face.z) * normal.z;
    closest = Math.min(closest, distance);
    if (i === 60) stoppedAt = p.x;
  }
  assert(closest > 0.25, `the capsule (radius 0.3) reached ${closest} m from the wall`);
  assertAlmostEquals(player.transform!.position.x, stoppedAt, 1e-3, "stopped at first contact");
  assert(scene.moves.some((move) => move.laneClamped), "the lane-locked fallback engaged");
  scene.dispose();
});

Deno.test("a lane-locked rider on a platform circling in the XY plane keeps its lane", async () => {
  const points = Array.from({ length: 12 }, (_, i) => {
    const angle = (i / 12) * 2 * Math.PI;
    return { x: 2 * Math.cos(angle), y: 3 + 2 * Math.sin(angle), z: 0.3 };
  });
  const scene = await physicsTestCharacterScene({
    perspective: "sideScroller",
    blocks: [
      FLOOR,
      {
        position: points[0]!,
        size: { x: 3, y: 0.4, z: 3 },
        kind: "kinematicPosition",
        platformPath: { points, mode: "loop", speed: 1.5, pauseSeconds: 0, ease: "linear" },
      },
    ],
    characters: [{ position: { x: 2, y: 3.71, z: 0.3 } }],
  });
  const player = scene.characters[0]!;
  const platform = scene.blocks[1]!;
  scene.step(5);
  assertEquals(player.characterState!.ground, platform.id);
  const offset = player.transform!.position.x - platform.transform!.position.x;
  for (let i = 0; i < 600; i++) {
    scene.step(1);
    assertEquals(player.transform!.position.z, 0.3, `Tick ${i}`);
  }
  assertEquals(player.characterState!.ground, platform.id);
  assertAlmostEquals(player.transform!.position.x - platform.transform!.position.x, offset, 0.01);
  scene.dispose();
});
