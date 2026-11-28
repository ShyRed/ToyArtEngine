/**
 * Knockback and hit-stun (PHY-18; M02 contract §5.5 step 2, §6.4): `knockbackCharacter` and the
 * stunned state machine on the fake scene.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { PhysicsTestCharacter } from "../testing/character_harness.ts";
import { isStunned, knockbackCharacter } from "./stun.ts";

Deno.test("knockbackCharacter replaces the velocity, stuns and cancels jump and dash", () => {
  const character = new PhysicsTestCharacter();
  character.step(2);
  character.state.jumping = true;
  character.state.mode = "dash";
  character.state.dashEndTick = 50;
  knockbackCharacter(character.state, { x: -4, y: 0, z: 1 }, 20);
  assertEquals(character.state.velocity, { x: -4, y: 0, z: 1 });
  assertEquals(character.state.mode, "stunned");
  assertEquals(character.state.stunEndTick, 20);
  assertEquals(character.state.jumping, false);
  assertEquals(character.state.dashEndTick, -1);
  assertEquals(character.state.grounded, true, "a horizontal knockback stays grounded");
  knockbackCharacter(character.state, { x: 0, y: 5, z: 0 }, 20);
  assertEquals(character.state.grounded, false);
  assertEquals(character.state.lastGroundedTick, -1);
  assert(isStunned(character.state, 19));
  assert(!isStunned(character.state, 20));
});

Deno.test("stun blocks input for its duration and discards presses made meanwhile", () => {
  const character = new PhysicsTestCharacter();
  character.step(2);
  const end = character.tick + 15;
  knockbackCharacter(character.state, { x: -6, y: 6, z: 0 }, end);
  character.intent.move.x = 1;
  character.step(3);
  character.pressJump();
  character.step(1);
  while (character.tick < end) {
    character.step(1);
    assertEquals(character.state.mode, "stunned");
    assert(character.state.velocity.x <= 0, "move is ignored while stunned");
  }
  assertEquals(character.jumpKinds(), []);
  assertEquals(character.state.jumpConsumedTick, 5);
  character.stepUntil(() => character.state.grounded);
  character.step(30);
  assertEquals(character.jumpKinds(), [], "the press made during the stun never fires");
  assert(character.state.velocity.x > 6, "input works again after the stun");
});

Deno.test("a stunned character flies under gravity and lands still stunned", () => {
  const character = new PhysicsTestCharacter();
  character.step(2);
  knockbackCharacter(character.state, { x: 3, y: 4, z: 0 }, character.tick + 120);
  character.stepUntil(() => character.state.grounded);
  assertEquals(character.state.mode, "stunned");
  // Horizontal speed decays at air.deceleration (20 m/s²): 3 m/s carries about 0.22 m.
  assert(character.position.x > 0.15 && character.position.x < 0.25, `${character.position.x}`);
  assertEquals(character.events.filter((event) => event.name === "characterLanded").length, 1);
});
