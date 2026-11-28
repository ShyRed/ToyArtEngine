/**
 * Moved poses reach the colliders before the next character move (M02 contract §4.6, §6.2, §6.5,
 * §7.2): a teleport, a Recenter and a static collider moved by a `transform` write are seen by the
 * KCC and the one-way rule in the very next Tick, not one Rapier step later.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { FloatingOrigin, Vec3 } from "@toyart/core";
import { teleport } from "../teleport.ts";
import { type PhysicsTestBlock, physicsTestCharacterScene } from "../testing/character_scene.ts";

const FLOOR: PhysicsTestBlock = { position: { x: 0, y: -0.5, z: 0 }, size: { x: 20, y: 1, z: 8 } };

/** Move the origin like a Recenter would (test Simulation sets it directly). */
function recenter(origin: FloatingOrigin, to: Vec3): void {
  const mutable = origin as { position: Vec3; version: number };
  mutable.position = { x: to.x, y: to.y, z: to.z };
  mutable.version++;
}

Deno.test("a character teleported to mid-air is not grounded, does not land and cannot coyote jump", async () => {
  const scene = await physicsTestCharacterScene({
    blocks: [FLOOR],
    characters: [{ position: { x: 0, y: 0.51, z: 0 } }],
  });
  const player = scene.characters[0]!;
  scene.step(5);
  assert(player.characterState!.grounded, "standing on the floor");
  const landingsBefore = scene.landings.length;
  teleport(scene.simulation.world, player.id, { x: 100, y: 20, z: 0 });
  const tick = scene.tick;
  scene.step(1);
  const move = scene.moves.find((m) => m.entity === player.id && m.tick === tick)!;
  assertEquals(move.kccGrounded, false, "the KCC moves from the teleported pose");
  assertEquals(move.ground, null);
  assertEquals(player.characterState!.grounded, false);
  assertEquals(scene.landings.length, landingsBefore, "no characterLanded");
  player.characterIntent!.jumpPressedTick = scene.tick;
  player.characterIntent!.jump = true;
  scene.step(1);
  assertEquals(scene.jumps.get(player.id), undefined, "no coyote jump in mid-air");
  assert(player.transform!.position.y < 20, "falling");
  scene.dispose();
});

Deno.test("a Recenter keeps a standing character grounded in every Tick", async () => {
  const scene = await physicsTestCharacterScene({
    blocks: [FLOOR],
    characters: [{ position: { x: 0, y: 0.51, z: 0 } }],
  });
  const player = scene.characters[0]!;
  scene.step(5);
  const landingsBefore = scene.landings.length;
  recenter(scene.simulation.world.resource("floatingOrigin"), { x: 3, y: 2, z: -1 });
  for (let i = 0; i < 5; i++) {
    scene.step(1);
    assert(player.characterState!.grounded, `grounded in Tick ${i} after the Recenter`);
  }
  assertEquals(scene.landings.length, landingsBefore, "no spurious landing");
  assertAlmostEquals(player.transform!.position.y, 0.5, 0.02);
  scene.dispose();
});

Deno.test("a static one-way platform moved by a transform write holds a character at its new top", async () => {
  const deepFloor: PhysicsTestBlock = {
    position: { x: 0, y: -10.5, z: 0 },
    size: { x: 20, y: 1, z: 8 },
  };
  const platform: PhysicsTestBlock = {
    position: { x: 0, y: 9.85, z: 0 },
    size: { x: 4, y: 0.3, z: 4 },
    oneWay: true,
  };
  const scene = await physicsTestCharacterScene({
    blocks: [deepFloor, platform],
    characters: [{ position: { x: 8, y: 0.51, z: 0 }, controller: {} }],
  });
  const player = scene.characters[0]!;
  const moved = scene.blocks[1]!;
  moved.transform!.position.y = -0.15; // top now at 0
  scene.step(1);
  teleport(scene.simulation.world, player.id, { x: 0, y: 1.5, z: 0 });
  scene.stepUntil(() => player.characterState!.grounded, 120);
  scene.step(2);
  assertEquals(player.characterState!.ground, moved.id);
  assertAlmostEquals(player.transform!.position.y, 0.51, 0.01);
  scene.dispose();
});
