/**
 * The `characterState` Component (M02 contract §5.1): runtime state of a Character Controller,
 * written by `physics.controllers` and the physics helpers. Every piece of controller memory lives
 * here, in `characterController`, `characterIntent` and `transform`, so a controller is re-steppable
 * from Component data.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** Runtime state of a Character Controller. */
export const CharacterState = defineComponent("characterState", {
  doc:
    "Runtime state of a Character Controller. Written by physics; read by everyone. Use teleport() or applyKnockback() rather than writing it.",
  authored: false,
  fields: {
    mode: field.enum(["grounded", "airborne", "wallSlide", "dash", "stunned"]),
    velocity: field.vec3({ unit: "m/s", doc: "Own velocity (platform carry excluded)." }),
    grounded: field.boolean(),
    ground: field.entity({
      doc:
        "Entity whose collider is under the feet (static collider-only Entities included); null in the air.",
    }),
    groundNormal: field.vec3({ default: { x: 0, y: 1, z: 0 } }),
    groundY: field.number({
      unit: "m",
      doc: "World Position y of the feet at the last grounded Tick (side-scroller camera framing).",
    }),
    platformVelocity: field.vec3({
      unit: "m/s",
      doc:
        "Velocity of the driven body under the character this Tick, at the character's position (0 when not on one).",
    }),
    wallSide: field.integer({
      default: 0,
      min: -1,
      max: 1,
      doc: "Platformer: -1 wall on -X, +1 wall on +X, 0 none.",
    }),
    facingYawDeg: field.number({ unit: "deg", doc: "Written to transform.rotation by writeback." }),
    lastGroundedTick: field.tick({
      doc: "Last Tick that ended grounded; -1 after a jump (no second coyote jump).",
    }),
    jumpConsumedTick: field.tick({
      doc:
        "characterIntent.jumpPressedTick of the last press used (jump or drop-through). A press p is new while p > jumpConsumedTick.",
    }),
    dashConsumedTick: field.tick({
      doc: "characterIntent.dashPressedTick of the last press used.",
    }),
    jumping: field.boolean({
      doc: "Rising from a jump (the release cut and apex hang apply only to jumps).",
    }),
    jumpCutDone: field.boolean(),
    airJumpsUsed: field.integer({ min: 0 }),
    airDashesUsed: field.integer({ min: 0 }),
    dashEndTick: field.tick(),
    dashReadyTick: field.tick(),
    dashDirection: field.vec3(),
    stunEndTick: field.tick(),
    dropThroughEndTick: field.tick(),
    wallJumpLockEndTick: field.tick(),
    landedTick: field.tick({ doc: "Last landing (camera framing, squash)." }),
    jumpedTick: field.tick(),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    characterState: ComponentData<typeof CharacterState>;
  }
}
