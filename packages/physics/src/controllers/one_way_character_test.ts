/**
 * One-way platforms and Character Controllers on real Rapier (PHY-14; M02 contract §6.2): jump up
 * through and land, a cap 1.5 m above the takeoff, drop-through with down + jump, and a rider on a
 * rising one-way lift.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { Entity } from "@toyart/core";
import { type PhysicsTestBlock, physicsTestCharacterScene } from "../testing/character_scene.ts";

const FLOOR: PhysicsTestBlock = { position: { x: 0, y: -0.5, z: 0 }, size: { x: 40, y: 1, z: 8 } };
/** A 0.3 m thick one-way cap whose top is 1.5 m above the floor. */
const CAP: PhysicsTestBlock = {
  position: { x: 0, y: 1.35, z: 0 },
  size: { x: 4, y: 0.3, z: 4 },
  oneWay: true,
};

const feet = (player: Entity) => player.transform!.position.y - 0.5;

Deno.test("a character jumps up through a one-way cap 1.5 m above the takeoff and lands on it", async () => {
  const scene = await physicsTestCharacterScene({
    blocks: [FLOOR, CAP],
    characters: [{ position: { x: 0, y: 0.51, z: 0 } }],
  });
  const player = scene.characters[0]!;
  scene.step(2);
  player.characterIntent!.jumpPressedTick = scene.tick;
  player.characterIntent!.jump = true;
  scene.step(1);
  let highest = 0;
  scene.stepUntil(() => {
    highest = Math.max(highest, feet(player));
    return player.characterState!.grounded;
  }, 120);
  assert(highest > 1.5, "passed up through the cap");
  assertAlmostEquals(feet(player), 1.5, 0.02);
  assertEquals(player.characterState!.ground, scene.blocks[1]!.id);
  scene.dispose();
});

Deno.test("down + jump drops through a one-way cap onto the floor", async () => {
  const scene = await physicsTestCharacterScene({
    blocks: [FLOOR, CAP],
    characters: [{ position: { x: 0, y: 2.01, z: 0 } }],
  });
  const player = scene.characters[0]!;
  scene.step(3);
  assertEquals(player.characterState!.ground, scene.blocks[1]!.id);
  player.characterIntent!.move.y = -1;
  player.characterIntent!.jumpPressedTick = scene.tick;
  player.characterIntent!.jump = true;
  scene.step(1);
  assertEquals(scene.jumps.get(player.id), undefined, "no jump");
  scene.stepUntil(() => player.characterState!.grounded && feet(player) < 1, 120);
  assertAlmostEquals(feet(player), 0, 0.05);
  assertEquals(player.characterState!.ground, scene.blocks[0]!.id);
  scene.dispose();
});

Deno.test("a rider on a rising one-way lift at 1.5 m/s stays on it for its whole travel", async () => {
  const lift: PhysicsTestBlock = {
    position: { x: 0, y: 0.15, z: 0 },
    size: { x: 2, y: 0.3, z: 2 },
    oneWay: true,
    kind: "kinematicPosition",
    platformPath: {
      points: [{ x: 0, y: 0.15, z: 0 }, { x: 0, y: 4.65, z: 0 }],
      mode: "once",
      speed: 1.5,
      ease: "linear",
      pauseSeconds: 0.2,
    },
  };
  const scene = await physicsTestCharacterScene({
    blocks: [FLOOR, lift],
    characters: [{ position: { x: 0, y: 0.81, z: 0 } }],
  });
  const player = scene.characters[0]!;
  const platform = scene.blocks[1]!;
  scene.step(3);
  for (let i = 0; i < 240; i++) {
    scene.step(1);
    assert(player.characterState!.grounded, `airborne in Tick ${scene.tick - 1}`);
    assertEquals(player.characterState!.ground, platform.id);
    const top = platform.transform!.position.y + 0.15;
    assertAlmostEquals(feet(player), top, 0.05, `Tick ${scene.tick - 1}`);
  }
  assertAlmostEquals(platform.transform!.position.y, 4.65, 1e-9, "the lift finished its travel");
  assertAlmostEquals(feet(player), 4.8, 0.02);
  scene.dispose();
});
