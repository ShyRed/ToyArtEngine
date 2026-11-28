/**
 * thirdPerson mode (PHY-12; M02 contract §5.2): moveYawDeg rotation, facing turns toward the
 * movement, per-mode jump defaults. Fake scene.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { PhysicsTestCharacter } from "../testing/character_harness.ts";

function thirdPerson(): PhysicsTestCharacter {
  const character = new PhysicsTestCharacter({
    controller: { movement: { mode: "thirdPerson" } },
  });
  character.step(2);
  return character;
}

Deno.test("forward input follows the camera yaw", () => {
  const character = thirdPerson();
  character.intent.move.y = 1;
  character.intent.moveYawDeg = 45;
  character.step(60);
  const s = Math.SQRT1_2 * 6;
  assertAlmostEquals(character.state.velocity.x, -s, 1e-9);
  assertAlmostEquals(character.state.velocity.z, -s, 1e-9);
  assertAlmostEquals(character.state.facingYawDeg, 45, 1e-9);
});

Deno.test("facing turns toward the movement at 540 °/s", () => {
  const character = thirdPerson();
  character.intent.move.x = 1;
  character.step(1);
  assertAlmostEquals(character.state.facingYawDeg, -9, 1e-9);
  character.step(9);
  assertEquals(character.state.facingYawDeg, -90);
});

Deno.test("thirdPerson jumps 1.8 m by default and is not lane-locked", () => {
  const character = thirdPerson();
  character.intent.move.y = 1;
  character.step(30);
  assert(character.position.z < -1);
  character.pressJump();
  character.step(1);
  let apex = 0;
  character.stepUntil(() => {
    apex = Math.max(apex, character.feetY);
    return character.state.grounded;
  });
  assert(apex >= 1.8 && apex <= 1.83, `${apex}`);
});

Deno.test("in the sideScroller Perspective a thirdPerson character is Z-locked", () => {
  const character = new PhysicsTestCharacter({
    controller: { movement: { mode: "thirdPerson" } },
    sideScroller: true,
    position: { x: 0, y: 0.5, z: 0.3 },
  });
  character.intent.move.y = 1;
  character.intent.move.x = 1;
  character.step(60);
  assertEquals(character.position.z, 0.3);
  assertEquals(character.state.velocity.z, 0);
  assert(character.position.x > 3);
});
