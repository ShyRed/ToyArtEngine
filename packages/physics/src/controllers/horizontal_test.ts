/**
 * Horizontal movement helpers (M02 contract §5.2, §5.5 steps 1, 4, 10): stick clamp, wish per
 * mode, acceleration rates, facing.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { createData } from "@toyart/core";
import { CHARACTER_DEFAULTS } from "../components/character_controller.ts";
import { CharacterState } from "../components/character_state.ts";
import {
  accelerateHorizontal,
  clampMove,
  facingDirection,
  updateFacing,
  wishVelocity,
} from "./horizontal.ts";
import type { MovementKnobs } from "./step_context.ts";

const platformer = CHARACTER_DEFAULTS.platformer.movement;
const topDown = CHARACTER_DEFAULTS.topDown.movement;

Deno.test("clampMove normalizes input longer than 1 and reads NaN as 0", () => {
  assertEquals(clampMove({ x: 0, y: 0 }, { x: 3, y: 4 }), { x: 0.6, y: 0.8 });
  assertEquals(clampMove({ x: 0, y: 0 }, { x: 0.5, y: -0.5 }), { x: 0.5, y: -0.5 });
  assertEquals(clampMove({ x: 0, y: 0 }, { x: NaN, y: 1 }), { x: 0, y: 1 });
});

Deno.test("platformer wish is move.x · maxSpeed along +X and ignores move.y and the yaw", () => {
  const wish = wishVelocity(
    { x: 0, y: 0, z: 0 },
    platformer,
    { x: -0.5, y: 1 },
    { moveYawDeg: 90 },
    true,
  );
  assertEquals(wish, { x: -3.5, y: 0, z: 0 });
});

Deno.test("planar wish rotates move by moveYawDeg; lockZ drops Z", () => {
  const wish = wishVelocity(
    { x: 0, y: 0, z: 0 },
    topDown,
    { x: 1, y: 0 },
    { moveYawDeg: 90 },
    false,
  );
  assertAlmostEquals(wish.x, 0, 1e-12);
  assertAlmostEquals(wish.z, -6, 1e-12);
  const locked = wishVelocity(
    { x: 0, y: 0, z: 0 },
    topDown,
    { x: 0, y: 1 },
    { moveYawDeg: 0 },
    true,
  );
  assertEquals(locked, { x: 0, y: 0, z: 0 });
});

Deno.test("ground rates: acceleration, turnAcceleration against the velocity, deceleration", () => {
  const dt = 1 / 60;
  const step = { dt };
  const v = { x: 0, y: 0, z: 0 };
  accelerateHorizontal(v, { x: 7, y: 0, z: 0 }, platformer, true, step);
  assertAlmostEquals(v.x, 70 * dt, 1e-12);
  v.x = 3;
  accelerateHorizontal(v, { x: -7, y: 0, z: 0 }, platformer, true, step);
  assertAlmostEquals(v.x, 3 - 140 * dt, 1e-12);
  v.x = 3;
  accelerateHorizontal(v, { x: 0, y: 0, z: 0 }, platformer, true, step);
  assertAlmostEquals(v.x, 3 - 90 * dt, 1e-12);
  v.x = 3;
  accelerateHorizontal(v, { x: 0, y: 0, z: 0 }, platformer, false, step);
  assertAlmostEquals(v.x, 3 - 20 * dt, 1e-12);
  v.x = 3;
  accelerateHorizontal(v, { x: -7, y: 0, z: 0 }, platformer, false, step);
  assertAlmostEquals(v.x, 3 - 35 * dt, 1e-12);
});

Deno.test("planar acceleration moves the XZ vector toward the wish and never overshoots", () => {
  const v = { x: 5.9, y: 0, z: 0 };
  accelerateHorizontal(v, { x: 6, y: 0, z: 0 }, topDown, true, { dt: 1 / 60 });
  assertEquals(v, { x: 6, y: 0, z: 0 });
  const p = { x: 6.9, y: 0, z: 0 };
  accelerateHorizontal(p, { x: 7, y: 0, z: 0 }, platformer, true, { dt: 1 / 60 });
  assertEquals(p.x, 7);
});

/** facingYawDeg after one updateFacing from `facing` with `wish`. */
function turned(
  knobs: Readonly<MovementKnobs>,
  facing: number,
  wish: { x: number; z: number },
  turnSpeed?: number,
  carrierYawDeg = 0,
): number {
  const state = createData(CharacterState.fields, { facingYawDeg: facing });
  const k = turnSpeed === undefined
    ? knobs
    : { ...knobs, ground: { ...knobs.ground, turnSpeedDegPerS: turnSpeed } };
  updateFacing(state, k, { x: wish.x, y: 0, z: wish.z }, { dt: 1 / 60, carrierYawDeg });
  return state.facingYawDeg;
}

Deno.test("facing: platformer ±90° by the wish side, planar toward the wish, turn by the shorter arc", () => {
  assertEquals(turned(platformer, -90, { x: 1, z: 0 }), -90);
  assertEquals(turned(platformer, 0, { x: 1, z: 0 }, 0), -90);
  assertEquals(turned(platformer, 0, { x: -1, z: 0 }, 0), 90);
  assertEquals(turned(platformer, 80, { x: 0, z: 0 }, 0), 90, "keeps the side it faces");
  assertEquals(turned(platformer, -80, { x: 0, z: 0 }, 0), -90);
  assertEquals(Math.abs(turned(topDown, 0, { x: 0, z: 1 }, 0)), 180);
  assertEquals(turned(topDown, 33, { x: 0, z: 0 }), 33);
  // 600 °/s = 10° per Tick, along the shorter arc across ±180°.
  assertAlmostEquals(
    turned(
      topDown,
      170,
      { x: Math.sin(170 * Math.PI / 180), z: Math.cos(170 * Math.PI / 180) },
      600,
    ),
    180,
    1e-9,
  );
  assertAlmostEquals(turned(topDown, 10, { x: -1, z: 0 }, 600), 20, 1e-9);
  // Carried planar characters turn with the carrier first; platformers do not.
  assertAlmostEquals(turned(topDown, 10, { x: 0, z: 0 }, 600, 5), 15, 1e-9);
  assertEquals(turned(platformer, -90, { x: 0, z: 0 }, 600, 5), -90);
  const forward = facingDirection({ x: 0, y: 0, z: 0 }, -90);
  assertAlmostEquals(forward.x, 1, 1e-12);
  assertAlmostEquals(forward.z, 0, 1e-12);
});
