/**
 * Wall slide and wall jump (PHY-10; M02 contract §5.2, §5.5 steps 6 and 9) on the fake scene.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { PhysicsTestCharacter } from "../testing/character_harness.ts";
import { canWallJump, wallSideFrom, wallSlides } from "./wall.ts";
import { CHARACTER_DEFAULTS } from "../components/character_controller.ts";

/** A platformer 6 m up next to a wall on +X (wall face at x = 1), pressing into it. */
function againstWall(pressInto = true): PhysicsTestCharacter {
  const character = new PhysicsTestCharacter({ groundY: -100, position: { x: 0.7, y: 6, z: 0 } });
  character.addBox({ x: 1, y: 0, z: -2 }, { x: 2, y: 10, z: 2 });
  character.intent.move.x = pressInto ? 1 : 0;
  return character;
}

Deno.test("falling while pressing into a wall slides at most wall.slideSpeed", () => {
  const character = againstWall();
  character.step(40);
  assertEquals(character.state.mode, "wallSlide");
  assertEquals(character.state.wallSide, 1);
  assertEquals(character.state.velocity.y, -2.5);
  assertEquals(character.state.velocity.x, 0);
});

Deno.test("without pressing into the wall the character just falls", () => {
  const character = againstWall(false);
  character.step(40);
  assertEquals(character.state.mode, "airborne");
  assert(character.state.velocity.y < -2.5);
});

Deno.test("a wall jump pushes away, rises with wall.jumpHeight and locks input for 0.15 s", () => {
  const character = againstWall();
  character.step(30);
  assertEquals(character.state.mode, "wallSlide");
  const tick = character.tick;
  character.pressJump();
  character.step(1);
  assertEquals(character.jumpKinds(), ["wall"]);
  assertAlmostEquals(character.state.velocity.x, -6, 1e-9);
  assert(character.state.velocity.y > 0);
  assertEquals(character.state.wallJumpLockEndTick, tick + 9);
  // Input (still +X) is ignored during the lock: the speed only decays at air.deceleration.
  // Locked Ticks: T + 1 .. T + 8 (the lock ends in Tick T + 9).
  character.step(8);
  assertAlmostEquals(character.state.velocity.x, -6 + 8 * 20 / 60, 1e-9);
  // From the lock's end Tick the wish accelerates at air.acceleration again.
  character.step(1);
  assertAlmostEquals(character.state.velocity.x, -6 + 8 * 20 / 60 + 35 / 60, 1e-9);
});

Deno.test("wall.enabled false: no wall slide, no wall jump", () => {
  const character = new PhysicsTestCharacter({
    groundY: -100,
    position: { x: 0.7, y: 6, z: 0 },
    controller: { movement: { mode: "platformer", wall: { enabled: false } } },
  });
  character.addBox({ x: 1, y: 0, z: -2 }, { x: 2, y: 10, z: 2 });
  character.intent.move.x = 1;
  character.step(30);
  assertEquals(character.state.mode, "airborne");
  character.pressJump();
  character.step(1);
  assertEquals(character.jumpKinds(), []);
});

Deno.test("wall helpers: side from the normal, slide and jump conditions", () => {
  const platformer = CHARACTER_DEFAULTS.platformer.movement;
  assertEquals(wallSideFrom(platformer, { wallNormalX: -1 }), 1);
  assertEquals(wallSideFrom(platformer, { wallNormalX: 0.8 }), -1);
  assertEquals(wallSideFrom(platformer, { wallNormalX: 0 }), 0);
  assertEquals(wallSideFrom(CHARACTER_DEFAULTS.topDown.movement, { wallNormalX: -1 }), 0);
  const falling = { x: 0, y: -1, z: 0 };
  assert(wallSlides(platformer, 1, falling, { x: 3, y: 0, z: 0 }));
  assert(!wallSlides(platformer, 1, falling, { x: -3, y: 0, z: 0 }));
  assert(!wallSlides(platformer, 1, { x: 0, y: 0.5, z: 0 }, { x: 3, y: 0, z: 0 }));
  const state = { grounded: false, mode: "airborne", wallSide: -1 } as const;
  assert(canWallJump(platformer, state as never));
  assert(!canWallJump(platformer, { ...state, grounded: true } as never));
  assert(!canWallJump(CHARACTER_DEFAULTS.thirdPerson.movement, state as never));
});
