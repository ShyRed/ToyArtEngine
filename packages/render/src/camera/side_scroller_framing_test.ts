/**
 * Side-scroller framing (REN-05) and the M02 exit criterion "vertical framing changes only after
 * landing (inside the airborne window)".
 *
 * The jump inputs are per-Tick samples of a platformer character with the §5.4 jump numbers
 * (`jump.height` 2 m, `timeToApex` 0.38 s, launch speed compensated by g·dt/2, jump held with the
 * apex hang, falling gravity × 1.6, a 7 m/s run, capsule center 0.5 m above the feet), in the shape render gets them from the
 * CameraPhysics seam: target, velocity, grounded and groundY.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertStrictEquals } from "@std/assert";
import type { Vec3 } from "@toyart/core";
import {
  createSideScrollerFraming,
  type SideScrollerFraming,
  type SideScrollerInput,
  stepSideScrollerFraming,
} from "./side_scroller_framing.ts";

const DT = 1 / 60;
const STAND = 0.5;
const VIEW_HALF_HEIGHT = 30 * Math.tan((10 * Math.PI) / 180);
const VIEW_HALF_WIDTH = VIEW_HALF_HEIGHT * (16 / 9);

/** One Tick of what the camera reads. */
interface Sample {
  readonly target: Vec3;
  readonly velocityX: number;
  readonly velocityY: number;
  readonly grounded: boolean;
  readonly groundY: number;
}

function input(sample: Sample, bounds?: SideScrollerInput["bounds"]): SideScrollerInput {
  return { ...sample, bounds, viewHalfWidth: VIEW_HALF_WIDTH, viewHalfHeight: VIEW_HALF_HEIGHT };
}

function standing(x: number, groundY: number, velocityX = 0): Sample {
  return {
    target: { x, y: groundY + STAND, z: 0 },
    velocityX,
    velocityY: 0,
    grounded: true,
    groundY,
  };
}

/** A running jump from `takeoffY` that lands on the first ground at `landingY` after `landingX` (descending). */
function jumpSamples(options: {
  readonly takeoffY: number;
  readonly landingY: number;
  readonly landingX: number;
  readonly height?: number;
}): { samples: Sample[]; landingTick: number; apex: number } {
  const height = options.height ?? 2;
  const timeToApex = 0.38;
  const gravity = (2 * height) / (timeToApex * timeToApex);
  let velocityY = (2 * height) / timeToApex + (gravity * DT) / 2;
  let feet = options.takeoffY;
  let x = 0;
  let apex = feet;
  let jumping = true;
  const samples: Sample[] = [];
  for (let tick = 0; tick < 600; tick++) {
    // §5.5 step 7 with jump held: apex hang (× 0.5) while |vy| < 0.8 m/s, falling × 1.6.
    if (jumping && Math.abs(velocityY) < 0.8) velocityY -= gravity * 0.5 * DT;
    else velocityY -= (velocityY > 0 ? gravity : gravity * 1.6) * DT;
    if (velocityY < -0.8) jumping = false;
    feet += velocityY * DT;
    x += 7 * DT;
    apex = Math.max(apex, feet);
    if (x >= options.landingX && velocityY < 0 && feet <= options.landingY) {
      samples.push(standing(x, options.landingY, 7));
      return { samples, landingTick: tick, apex };
    }
    samples.push({
      target: { x, y: feet + STAND, z: 0 },
      velocityX: 7,
      velocityY,
      grounded: false,
      groundY: options.takeoffY,
    });
  }
  throw new Error("the jump never landed");
}

/** A framing initialized and run for `ticks` Ticks standing on `groundY`. */
function settled(groundY: number, ticks: number, startGroundY = groundY): SideScrollerFraming {
  const state = createSideScrollerFraming();
  stepSideScrollerFraming(state, input(standing(0, startGroundY)), DT);
  for (let tick = 0; tick < ticks; tick++) {
    stepSideScrollerFraming(state, input(standing(0, groundY)), DT);
  }
  return state;
}

Deno.test("exit criterion: focusY stays bit-identical while airborne inside the window and moves only after grounded (2 m ledge)", () => {
  // Stepped up 0.5 m half a second before the jump: focusY is still on its way to the ground.
  const state = settled(0, 30, -0.5);
  const before = state.focusY;
  assert(before < 0 && before > -0.5, `focus still settling (${before})`);
  const { samples, landingTick, apex } = jumpSamples({ takeoffY: 0, landingY: 2, landingX: 2 });
  assert(apex >= 2 && apex <= 2.03, `held apex ${apex}`);
  for (let tick = 0; tick < landingTick; tick++) {
    stepSideScrollerFraming(state, input(samples[tick]), DT);
    assertStrictEquals(state.focusY, before, `airborne Tick ${tick}`);
  }
  stepSideScrollerFraming(state, input(samples[landingTick]), DT);
  assert(state.focusY > before, "the landing Tick moves the framing toward the ledge");
  for (let tick = 0; tick < 240; tick++) {
    stepSideScrollerFraming(state, input(standing(20, 2)), DT);
  }
  assertEquals(state.focusY, 2, "the framing rests on the ledge height");
});

Deno.test("exit criterion: a jump inside the 2.5 m window plus a 1 m drop does not move focusY before landing", () => {
  const state = settled(1, 30);
  assertEquals(state.focusY, 1);
  const { samples, landingTick } = jumpSamples({ takeoffY: 1, landingY: 0, landingX: 0 });
  for (let tick = 0; tick < landingTick; tick++) {
    stepSideScrollerFraming(state, input(samples[tick]), DT);
    assertStrictEquals(state.focusY, 1, `airborne Tick ${tick}`);
  }
  stepSideScrollerFraming(state, input(samples[landingTick]), DT);
  assert(state.focusY < 1, "moves after landing on the lower ledge");
});

Deno.test("airborne window: feet above the window move focusY to put them on the top edge", () => {
  const state = settled(0, 10);
  const { samples, landingTick } = jumpSamples({
    takeoffY: 0,
    landingY: 0,
    landingX: 0,
    height: 4,
  });
  let left = false;
  for (let tick = 0; tick < landingTick; tick++) {
    const previous = state.focusY;
    const sample = samples[tick];
    stepSideScrollerFraming(state, input(sample), DT);
    const feet = sample.target.y - STAND;
    if (feet > previous + 2.5) {
      left = true;
      assertStrictEquals(state.focusY, feet - 2.5, `Tick ${tick}`);
    } else if (feet < previous - 1) {
      assertStrictEquals(state.focusY, feet + 1, `Tick ${tick}`);
    } else {
      assertStrictEquals(state.focusY, previous, `Tick ${tick}`);
    }
  }
  assert(left, "a 4 m launch leaves the 2.5 m window");
});

Deno.test("airborne window: a drop of more than 1 m moves focusY to keep the feet on the bottom edge", () => {
  const state = settled(3, 10);
  stepSideScrollerFraming(state, input({ ...standing(0, 3), grounded: false, groundY: 3 }), DT);
  const sample = { ...standing(0, 1.5), grounded: false, groundY: 3, velocityY: -5 };
  stepSideScrollerFraming(state, input(sample), DT);
  assertStrictEquals(state.focusY, 1.5 + 1);
});

Deno.test("framing targets the ground height, not target.y", () => {
  const state = createSideScrollerFraming();
  const tall = (groundY: number) => ({
    ...standing(0, groundY),
    target: { x: 0, y: groundY + 0.9, z: 0 },
  });
  stepSideScrollerFraming(state, input(tall(0)), DT);
  assertEquals([state.focusY, state.standOffset], [0, 0.9]);
  for (let tick = 0; tick < 300; tick++) stepSideScrollerFraming(state, input(tall(3)), DT);
  assertEquals(state.focusY, 3);
  assertAlmostEquals(state.standOffset, 0.9, 1e-12);
});

Deno.test("first call initializes from the input; dt 0 changes nothing", () => {
  const state = createSideScrollerFraming();
  const sample = { ...standing(4, 2), target: { x: 4, y: 3, z: 0 }, grounded: false };
  stepSideScrollerFraming(state, input(sample), DT);
  assertEquals(state, {
    focusX: 4,
    focusY: 2,
    standOffset: 1,
    lookAheadX: 0,
    lookDirection: 0,
    reverseSeconds: 0,
    airborneSeconds: 0,
    fallOffset: 0,
    initialized: true,
    boundsOffsetX: 0,
    boundsOffsetY: 0,
  });
  const copy = { ...state };
  stepSideScrollerFraming(state, input(standing(40, 9, 7)), 0);
  assertEquals(state, copy);
});

Deno.test("dead zone: focusX moves only as far as needed to keep target.x within ±0.75 m", () => {
  const state = settled(0, 1);
  stepSideScrollerFraming(state, input(standing(0.5, 0)), DT);
  assertEquals(state.focusX, 0);
  stepSideScrollerFraming(state, input(standing(2, 0)), DT);
  assertEquals(state.focusX, 1.25);
  stepSideScrollerFraming(state, input(standing(-1, 0)), DT);
  assertEquals(state.focusX, -0.25);
});

Deno.test("look-ahead: leads 2.5 m in the move direction; a reversal waits 0.25 s of opposite movement", () => {
  const state = settled(0, 1);
  let x = 0;
  for (let tick = 0; tick < 120; tick++) {
    x += 7 * DT;
    stepSideScrollerFraming(state, input(standing(x, 0, 7)), DT);
  }
  assertEquals(state.lookDirection, 1);
  assertAlmostEquals(state.lookAheadX, 2.5, 0.01);
  // 14 Ticks (0.233 s) of opposite movement: no reversal yet.
  for (let tick = 0; tick < 14; tick++) {
    x -= 7 * DT;
    stepSideScrollerFraming(state, input(standing(x, 0, -7)), DT);
  }
  assertEquals(state.lookDirection, 1);
  // A pause resets the reversal timer (it needs continuous movement).
  stepSideScrollerFraming(state, input(standing(x, 0, 0)), DT);
  assertEquals(state.reverseSeconds, 0);
  for (let tick = 0; tick < 14; tick++) {
    stepSideScrollerFraming(state, input(standing(x, 0, -7)), DT);
  }
  assertEquals(state.lookDirection, 1);
  stepSideScrollerFraming(state, input(standing(x, 0, -7)), DT);
  assertEquals(state.lookDirection, -1, "15 Ticks = 0.25 s reverses");
  for (let tick = 0; tick < 120; tick++) {
    stepSideScrollerFraming(state, input(standing(x, 0, -7)), DT);
  }
  assertAlmostEquals(state.lookAheadX, -2.5, 0.01);
});

Deno.test("look-ahead: slower than 0.5 m/s keeps the look direction", () => {
  const state = settled(0, 1);
  stepSideScrollerFraming(state, input(standing(0, 0, 0.4)), DT);
  assertEquals(state.lookDirection, 0);
  stepSideScrollerFraming(state, input(standing(0, 0, -3)), DT);
  assertEquals(state.lookDirection, -1, "the first direction applies at once");
});

Deno.test("fall look-down: after 1 s airborne while falling, fallOffset eases to -2 m over 0.4 s and back on landing", () => {
  const state = settled(0, 1);
  const falling = (tick: number) => ({
    ...standing(0, 0),
    target: { x: 0, y: STAND - 0.5 * tick * DT, z: 0 }, // a slow slide down stays in the window
    velocityY: -0.5,
    grounded: false,
  });
  for (let tick = 1; tick <= 60; tick++) stepSideScrollerFraming(state, input(falling(tick)), DT);
  assertEquals(state.fallOffset, 0, "not after exactly 1 s");
  for (let tick = 61; tick <= 85; tick++) stepSideScrollerFraming(state, input(falling(tick)), DT);
  assertAlmostEquals(state.fallOffset, -2, 1e-9);
  stepSideScrollerFraming(state, input(standing(0, -0.7)), DT);
  assert(state.fallOffset > -2 && state.fallOffset < 0);
  for (let tick = 0; tick < 24; tick++) {
    stepSideScrollerFraming(state, input(standing(0, -0.7)), DT);
  }
  assertEquals(state.fallOffset, 0);
});

Deno.test("fall look-down: rising after 1 s airborne does not look down", () => {
  const state = settled(0, 1);
  for (let tick = 0; tick < 90; tick++) {
    stepSideScrollerFraming(state, input({ ...standing(0, 0), velocityY: 1, grounded: false }), DT);
  }
  assertEquals(state.fallOffset, 0);
});

Deno.test("bounds: the view center is clamped to the bounds shrunk by the half view, at once on the first call", () => {
  const bounds = { min: { x: 0, y: 0, z: 0 }, max: { x: 40, y: 20, z: 0 } };
  const state = createSideScrollerFraming();
  stepSideScrollerFraming(state, input(standing(1, 0), bounds), DT);
  assertAlmostEquals(state.focusX + state.lookAheadX + state.boundsOffsetX, VIEW_HALF_WIDTH, 1e-12);
  assertAlmostEquals(state.focusY + 1.5 + state.boundsOffsetY, VIEW_HALF_HEIGHT, 1e-12);
});

Deno.test("bounds: inside them nothing changes; leaving them eases the clamp in over 0.5 s (soft stop)", () => {
  const bounds = { min: { x: -100, y: -10, z: 0 }, max: { x: 30, y: 40, z: 0 } };
  const state = createSideScrollerFraming();
  stepSideScrollerFraming(state, input(standing(0, 0), bounds), DT);
  assertEquals([state.boundsOffsetX, state.boundsOffsetY], [0, 0]);
  const center = () => state.focusX + state.lookAheadX + state.boundsOffsetX;
  const limit = 30 - VIEW_HALF_WIDTH;
  stepSideScrollerFraming(state, input(standing(40, 0), bounds), DT);
  assert(center() > limit, "not a hard stop");
  for (let tick = 0; tick < 29; tick++) {
    stepSideScrollerFraming(state, input(standing(40, 0), bounds), DT);
  }
  const remaining = center() - limit;
  const first = 40 - 0.75 - limit;
  assert(remaining > 0 && remaining < first * 0.06, `≈ 95 % settled after 0.5 s (${remaining})`);
  for (let tick = 0; tick < 240; tick++) {
    stepSideScrollerFraming(state, input(standing(40, 0), bounds), DT);
  }
  assertAlmostEquals(center(), limit, 1e-6);
});

Deno.test("bounds: a view larger than the bounds centers on them", () => {
  const bounds = { min: { x: 40, y: 0, z: 0 }, max: { x: 46, y: 4, z: 0 } };
  const state = createSideScrollerFraming();
  stepSideScrollerFraming(state, input(standing(41, 0), bounds), DT);
  assertAlmostEquals(state.focusX + state.boundsOffsetX, 43, 1e-12);
  assertAlmostEquals(state.focusY + 1.5 + state.boundsOffsetY, 2, 1e-12);
});
