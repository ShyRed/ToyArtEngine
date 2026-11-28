/**
 * The carry pass and the character's own movement together (M02 contract §5.5, §6.1 implementation
 * notes): walking while carried toward a wall never ends inside the wall, and the jump Tick off a
 * moving platform moves by the character's own velocity plus one carry, not two.
 *
 * @module
 */

import { assert, assertAlmostEquals } from "@std/assert";
import type { Perspective } from "@toyart/core";
import type { CharacterControllerData } from "../controllers/step_context.ts";
import { type PhysicsTestBlock, physicsTestCharacterScene } from "../testing/character_scene.ts";

const RADIUS = 0.3;
/** Face of the wall the platform carries the character toward, m. */
const WALL_FACE = 4;

/** An 8 m platform (top y = 1) sliding +X at 3 m/s, passing under a wall whose bottom is y = 1.3. */
const SLIDER: PhysicsTestBlock = {
  position: { x: 0, y: 0.8, z: 0 },
  size: { x: 8, y: 0.4, z: 4 },
  kind: "kinematicPosition",
  platformPath: {
    points: [{ x: 0, y: 0.8, z: 0 }, { x: 30, y: 0.8, z: 0 }],
    speed: 3,
    mode: "once",
    ease: "linear",
    pauseSeconds: 0,
  },
};
const WALL: PhysicsTestBlock = {
  position: { x: WALL_FACE + 0.5, y: 3.15, z: 0 },
  size: { x: 1, y: 3.7, z: 8 },
};

async function frontOfCarriedWalker(
  mode: CharacterControllerData["movement"]["mode"],
  perspective: Perspective,
): Promise<number> {
  const scene = await physicsTestCharacterScene({
    perspective,
    blocks: [SLIDER, WALL],
    characters: [{ position: { x: 0, y: 1.51, z: 0 }, controller: { movement: { mode } } }],
  });
  const walker = scene.characters[0]!;
  walker.characterIntent!.move.x = 1;
  let front = -Infinity;
  for (let i = 0; i < 90; i++) {
    scene.step(1);
    front = Math.max(front, walker.transform!.position.x + RADIUS);
  }
  scene.dispose();
  return front;
}

Deno.test("a character walking while carried toward a wall stops at the wall, never inside it", async () => {
  const cases = [
    ["platformer", "sideScroller"],
    ["platformer", "full3d"],
    ["thirdPerson", "full3d"],
  ] as const;
  for (const [mode, perspective] of cases) {
    const front = await frontOfCarriedWalker(mode, perspective);
    assert(front <= WALL_FACE + 1e-3, `${mode}/${perspective}: capsule front at ${front}`);
    assert(front > WALL_FACE - 0.05, `${mode}/${perspective}: reached the wall (${front})`);
  }
});

Deno.test("the jump Tick off a sliding platform moves by one carry, not two", async () => {
  const scene = await physicsTestCharacterScene({
    perspective: "sideScroller",
    blocks: [SLIDER],
    characters: [{
      position: { x: 0, y: 1.51, z: 0 },
      controller: { movement: { mode: "platformer" } },
    }],
  });
  const rider = scene.characters[0]!;
  scene.step(10);
  const dt = 1 / 60;
  let x = rider.transform!.position.x;
  scene.step(1);
  const carry = rider.transform!.position.x - x;
  assertAlmostEquals(carry, 3 * dt, 1e-3, "a standing rider moves with the platform");
  x = rider.transform!.position.x;
  rider.characterIntent!.jumpPressedTick = scene.tick;
  rider.characterIntent!.jump = true;
  scene.step(1);
  const launch = rider.transform!.position.x - x;
  assertAlmostEquals(launch, carry, 1e-3, "jump Tick: one carry");
  assert(rider.characterState!.velocity.x > 2.9, "the launch inherited the platform's vx");
  scene.dispose();
});
