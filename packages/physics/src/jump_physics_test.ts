import { assertAlmostEquals, assertEquals } from "@std/assert";
import { jumpPhysics, launchSpeedFor } from "./jump_physics.ts";

/** Feet rise at the apex of a held jump integrated like §5.5 (gravity before the move). */
function heldApex(speed: number, gravity: number, dt: number): number {
  let vy = speed;
  let y = 0;
  let best = 0;
  for (let i = 0; i < 10_000 && (vy > 0 || i === 0); i++) {
    vy -= gravity * dt;
    y += vy * dt;
    best = Math.max(best, y);
  }
  return best;
}

Deno.test("jumpPhysics derives gravity 2h/T² and the Tick-compensated launch speed", () => {
  const { gravity, speed } = jumpPhysics(2, 0.38, 1 / 60);
  assertAlmostEquals(gravity, (2 * 2) / (0.38 * 0.38), 1e-12);
  assertAlmostEquals(gravity, 27.7, 0.01);
  assertAlmostEquals(speed, (2 * 2) / 0.38 + gravity / 120, 1e-12);
  assertAlmostEquals(speed, 10.76, 0.01);
});

Deno.test("launchSpeedFor is sqrt(2gh) + g·dt/2, and 0 for height 0", () => {
  assertAlmostEquals(launchSpeedFor(20, 1.5, 0.02), Math.sqrt(60) + 0.2, 1e-12);
  assertEquals(launchSpeedFor(20, 0, 0.02), 0);
  assertEquals(jumpPhysics(0, 0.4, 1 / 60).speed, 0);
});

Deno.test("the compensated launch peaks at the jump height within 1 cm at 60 and 30 Hz", () => {
  for (const tickRate of [60, 30]) {
    for (const [height, timeToApex] of [[2, 0.38], [1.2, 0.3], [1.8, 0.4]]) {
      const dt = 1 / tickRate;
      const { gravity, speed } = jumpPhysics(height, timeToApex, dt);
      const apex = heldApex(speed, gravity, dt);
      assertAlmostEquals(apex, height, 0.01, `${height} m at ${tickRate} Hz`);
      // The continuous formula alone falls short by about v·dt/2.
      const uncompensated = heldApex(Math.sqrt(2 * gravity * height), gravity, dt);
      assertAlmostEquals(height - uncompensated, speed * dt / 2, 0.03);
    }
  }
});
