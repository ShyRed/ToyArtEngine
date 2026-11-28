/**
 * The per-mode Character Controller defaults (M02 contract §5.1): `CHARACTER_DEFAULTS` equals
 * `createData` with the mode, carries the normative knob table, and the Component data of the
 * character Components and `platformPath` round-trips JSON (invariant P1).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createData } from "@toyart/core";
import { CHARACTER_DEFAULTS, CharacterController } from "./character_controller.ts";
import { CharacterIntent } from "./character_intent.ts";
import { CharacterState } from "./character_state.ts";
import { PlatformPath } from "./platform_path.ts";

Deno.test("CHARACTER_DEFAULTS per mode equal createData with that mode", () => {
  for (const mode of ["platformer", "topDown", "thirdPerson"] as const) {
    assertEquals(
      CHARACTER_DEFAULTS[mode],
      createData(CharacterController.fields, { movement: { mode } }),
      mode,
    );
  }
});

Deno.test("CHARACTER_DEFAULTS carry the normative per-mode knob table", () => {
  const table = (["platformer", "topDown", "thirdPerson"] as const).map((mode) => {
    const m = CHARACTER_DEFAULTS[mode].movement;
    return [
      m.ground.maxSpeed,
      m.ground.acceleration,
      m.ground.deceleration,
      m.ground.turnAcceleration,
      m.ground.turnSpeedDegPerS,
      m.air.acceleration,
      m.air.deceleration,
      m.air.maxFallSpeed,
      m.jump.enabled,
      m.jump.height,
      m.jump.timeToApex,
      m.jump.fallGravityMultiplier,
      m.jump.airJumpHeight,
      m.wall.enabled,
      m.dash.enabled,
    ];
  });
  assertEquals(table, [
    [7, 70, 90, 140, 1080, 35, 20, 18, true, 2.0, 0.38, 1.6, 1.5, true, false],
    [6, 40, 50, 80, 720, 20, 10, 18, false, 1.2, 0.3, 1.2, 1.0, false, true],
    [6, 40, 50, 80, 540, 20, 10, 18, true, 1.8, 0.4, 1.5, 1.4, false, false],
  ]);
  for (const mode of ["platformer", "topDown", "thirdPerson"] as const) {
    const m = CHARACTER_DEFAULTS[mode].movement;
    assertEquals(
      [
        m.ground.directions,
        m.jump.releaseVelocityScale,
        m.jump.apexSpeedThreshold,
        m.jump.apexGravityMultiplier,
        m.jump.coyoteTime,
        m.jump.bufferTime,
        m.jump.airJumps,
        m.jump.dropThroughTime,
        m.wall.slideSpeed,
        m.wall.jumpHeight,
        m.wall.jumpAwaySpeed,
        m.wall.inputLockTime,
        m.dash.speed,
        m.dash.duration,
        m.dash.cooldown,
        m.dash.airDashes,
      ],
      ["analog", 0.5, 0.8, 0.5, 0.1, 0.12, 0, 0.25, 2.5, 1.8, 6, 0.15, 16, 0.18, 0.5, 1],
      mode,
    );
  }
  const shared = CHARACTER_DEFAULTS.platformer;
  assertEquals(
    [shared.height, shared.radius, shared.slopeLimitDeg, shared.stepHeight, shared.snapDistance],
    [1.0, 0.3, 45, 0.3, 0.2],
  );
  assertEquals([shared.pushMass, shared.mass, shared.inheritPlatformVelocity], [40, 40, true]);
});

Deno.test("character and platform Component data round-trips JSON", () => {
  for (
    const data of [
      CHARACTER_DEFAULTS.topDown,
      createData(CharacterIntent.fields, { move: { x: 0.5, y: -1 }, jumpPressedTick: 12 }),
      createData(CharacterState.fields, { mode: "dash", ground: 7 as never, wallSide: -1 }),
      createData(PlatformPath.fields, { points: [{ x: 1, y: 2, z: 3 }], mode: "loop" }),
    ]
  ) {
    assertEquals(JSON.parse(JSON.stringify(data)), data);
  }
});
