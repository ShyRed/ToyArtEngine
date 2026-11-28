/**
 * topDown mode (PHY-11; M02 contract §5.2): camera-relative wish, 8-direction snap, turn speed,
 * dash distance, cooldown and press use, jump off by default. Fake scene.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { PhysicsTestCharacter } from "../testing/character_harness.ts";

function topDown(patch: Record<string, unknown> = {}): PhysicsTestCharacter {
  const character = new PhysicsTestCharacter({
    controller: { movement: { mode: "topDown", ...patch } },
  });
  character.step(2);
  return character;
}

Deno.test("move is rotated by moveYawDeg into XZ (yaw 0: move.y+ is -Z)", () => {
  const forward = topDown();
  forward.intent.move.y = 1;
  forward.step(60);
  assertAlmostEquals(forward.state.velocity.z, -6, 1e-9);
  assertAlmostEquals(forward.state.velocity.x, 0, 1e-9);

  const turned = topDown();
  turned.intent.move.y = 1;
  turned.intent.moveYawDeg = 90;
  turned.step(60);
  assertAlmostEquals(turned.state.velocity.x, -6, 1e-9);
  assertAlmostEquals(turned.state.velocity.z, 0, 1e-9);
  assert(turned.position.x < -4);
});

Deno.test("directions eight snaps the wish to 45° steps", () => {
  const character = topDown({ ground: { directions: "eight" } });
  character.intent.move.x = 0.9;
  character.intent.move.y = 0.35;
  character.step(60);
  assertAlmostEquals(character.state.velocity.z, 0, 1e-9);
  assertAlmostEquals(character.state.velocity.x, 6 * Math.hypot(0.9, 0.35), 1e-9);
  const diagonal = topDown({ ground: { directions: "eight" } });
  diagonal.intent.move.x = 0.6;
  diagonal.intent.move.y = 0.8;
  diagonal.step(60);
  assertAlmostEquals(diagonal.state.velocity.x, -diagonal.state.velocity.z, 1e-9);
  const analog = topDown();
  analog.intent.move.x = 0.9;
  analog.intent.move.y = 0.35;
  analog.step(60);
  assert(analog.state.velocity.z < -1);
});

Deno.test("facing turns toward the wish at turnSpeedDegPerS (720 °/s: half a turn in 15 Ticks)", () => {
  const character = topDown();
  assertEquals(character.state.facingYawDeg, 0);
  character.intent.move.y = -1;
  character.step(14);
  assert(Math.abs(character.state.facingYawDeg) < 180);
  character.step(1);
  assertEquals(Math.abs(character.state.facingYawDeg), 180);
  const snap = topDown({ ground: { turnSpeedDegPerS: 0 } });
  snap.intent.move.x = 1;
  snap.step(1);
  assertEquals(snap.state.facingYawDeg, -90);
});

Deno.test("a dash moves 2.93 m ± 0.05 during its 11 Ticks along the wish", () => {
  const character = topDown();
  character.intent.move.x = 1;
  character.step(30);
  const start = character.position.x;
  character.pressDash();
  character.step(1);
  assertEquals(character.state.mode, "dash");
  character.step(10);
  assertEquals(character.state.mode, "dash");
  const distance = character.position.x - start;
  assertAlmostEquals(distance, 2.93, 0.05);
  character.step(1);
  assertEquals(character.state.mode, "grounded");
  assert(character.state.velocity.x <= 6 + 1e-9);
});

Deno.test("a dash without a wish goes along the facing; vertical speed stays 0", () => {
  const character = topDown();
  character.intent.move.x = -1;
  character.step(30);
  character.intent.move.x = 0;
  character.step(1);
  character.pressDash();
  character.step(1);
  assertAlmostEquals(character.state.dashDirection.x, -1, 1e-12);
  assertAlmostEquals(character.state.dashDirection.z, 0, 1e-12);
  assertEquals(character.state.velocity.y, 0);
});

Deno.test("dash cooldown 0.5 s from the start; each press is used once", () => {
  const character = topDown();
  character.pressDash();
  const first = character.tick;
  character.step(1);
  assertEquals(character.state.dashReadyTick, first + 30);
  character.step(19);
  character.pressDash();
  character.step(1);
  assertEquals(character.state.mode, "grounded", "still cooling down");
  assertEquals(character.state.dashConsumedTick, first);
  character.step(9);
  // The stale stamp is not re-used once the cooldown is over.
  character.step(5);
  assertEquals(character.state.mode, "grounded");
  character.pressDash();
  character.step(1);
  assertEquals(character.state.mode, "dash");
});

Deno.test("air dashes are limited by dash.airDashes until landing", () => {
  const character = new PhysicsTestCharacter({
    position: { x: 0, y: 20, z: 0 },
    controller: { movement: { mode: "topDown", dash: { cooldown: 0 } } },
  });
  character.pressDash();
  character.step(12);
  assertEquals(character.state.airDashesUsed, 1);
  character.pressDash();
  character.step(1);
  assertEquals(character.state.mode, "airborne");
  character.stepUntil(() => character.state.grounded);
  assertEquals(character.state.airDashesUsed, 0);
});

Deno.test("topDown defaults do not jump", () => {
  const character = topDown();
  character.pressJump();
  character.step(3);
  assertEquals(character.jumpKinds(), []);
});

Deno.test("walls slide a topDown character along them (no wall slide state)", () => {
  const character = topDown();
  character.addBox({ x: 1, y: 0, z: -5 }, { x: 2, y: 2, z: 5 });
  character.intent.move.x = 1;
  character.intent.move.y = 1;
  character.step(60);
  assertAlmostEquals(character.position.x, 0.7, 1e-9);
  assert(character.position.z < -2);
  assertEquals(character.state.mode, "grounded");
  assertEquals(character.state.wallSide, 0);
});
