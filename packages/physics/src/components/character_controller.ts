/**
 * The `characterController` Component and its per-mode defaults (PHY-09..PHY-12; M02 contract
 * §5.1). A Character Controller is an Entity with `transform` and `characterController`; physics
 * adds `characterIntent` and `characterState`. `transform.position` is the capsule center.
 *
 * Each `movement` mode carries its own defaults, so `{ movement: { mode: "topDown" } }` already
 * yields every top-down default; the per-mode table is normative (§5.1, packages/physics/README.md).
 *
 * @module
 */

import { type ComponentData, createData, defineComponent, field } from "@toyart/core";

/** Per-mode defaults of the movement knob groups (one number/boolean per mode-specific knob). */
interface MovementDefaults {
  readonly maxSpeed: number;
  readonly acceleration: number;
  readonly deceleration: number;
  readonly turnAcceleration: number;
  readonly turnSpeedDegPerS: number;
  readonly airAcceleration: number;
  readonly airDeceleration: number;
  readonly jumpEnabled: boolean;
  readonly jumpHeight: number;
  readonly timeToApex: number;
  readonly fallGravityMultiplier: number;
  readonly airJumpHeight: number;
  readonly wallEnabled: boolean;
  readonly dashEnabled: boolean;
}

/** Platformer: a 7 m/s storybook run, 2 m jumps on the 1 m block grid, wall slide/jump. */
const PLATFORMER_DEFAULTS: MovementDefaults = {
  maxSpeed: 7,
  acceleration: 70,
  deceleration: 90,
  turnAcceleration: 140,
  turnSpeedDegPerS: 1080,
  airAcceleration: 35,
  airDeceleration: 20,
  jumpEnabled: true,
  jumpHeight: 2.0,
  timeToApex: 0.38,
  fallGravityMultiplier: 1.6,
  airJumpHeight: 1.5,
  wallEnabled: true,
  dashEnabled: false,
};

/** Top-down: a 6 m/s diorama run, no jump, dash lanes. */
const TOP_DOWN_DEFAULTS: MovementDefaults = {
  maxSpeed: 6,
  acceleration: 40,
  deceleration: 50,
  turnAcceleration: 80,
  turnSpeedDegPerS: 720,
  airAcceleration: 20,
  airDeceleration: 10,
  jumpEnabled: false,
  jumpHeight: 1.2,
  timeToApex: 0.3,
  fallGravityMultiplier: 1.2,
  airJumpHeight: 1.0,
  wallEnabled: false,
  dashEnabled: true,
};

/** Third-person: a 6 m/s run with camera-relative movement and a 1.8 m jump. */
const THIRD_PERSON_DEFAULTS: MovementDefaults = {
  maxSpeed: 6,
  acceleration: 40,
  deceleration: 50,
  turnAcceleration: 80,
  turnSpeedDegPerS: 540,
  airAcceleration: 20,
  airDeceleration: 10,
  jumpEnabled: true,
  jumpHeight: 1.8,
  timeToApex: 0.4,
  fallGravityMultiplier: 1.5,
  airJumpHeight: 1.4,
  wallEnabled: false,
  dashEnabled: false,
};

/** The five knob groups; every mode has the same shape, so `movement.jump.height` needs no narrowing. */
function movementKnobs(d: MovementDefaults) {
  return {
    ground: field.object({
      maxSpeed: field.number({ default: d.maxSpeed, min: 0, unit: "m/s" }),
      acceleration: field.number({ default: d.acceleration, min: 0, unit: "m/s2" }),
      deceleration: field.number({ default: d.deceleration, min: 0, unit: "m/s2" }),
      turnAcceleration: field.number({
        default: d.turnAcceleration,
        min: 0,
        unit: "m/s2",
        doc: "Used instead of acceleration when the wish points against the velocity.",
      }),
      directions: field.enum(["analog", "eight"], {
        doc: "Planar modes: eight snaps the wish direction to 45° steps.",
      }),
      turnSpeedDegPerS: field.number({
        default: d.turnSpeedDegPerS,
        min: 0,
        unit: "deg/s",
        doc: "Planar facing turn rate; 0 = snap.",
      }),
    }),
    air: field.object({
      acceleration: field.number({ default: d.airAcceleration, min: 0, unit: "m/s2" }),
      deceleration: field.number({ default: d.airDeceleration, min: 0, unit: "m/s2" }),
      maxFallSpeed: field.number({ default: 18, min: 0, unit: "m/s" }),
    }),
    jump: field.object({
      enabled: field.boolean({ default: d.jumpEnabled }),
      height: field.number({
        default: d.jumpHeight,
        min: 0,
        unit: "m",
        doc:
          "Feet rise at the apex of a held jump, apex hang excluded (exact within 1 cm at any tick rate: the launch speed is compensated for the discrete Tick, §5.4).",
      }),
      timeToApex: field.number({ default: d.timeToApex, min: 0.05, unit: "s" }),
      fallGravityMultiplier: field.number({
        default: d.fallGravityMultiplier,
        min: 1,
        doc: "Gravity scale while falling.",
      }),
      releaseVelocityScale: field.number({
        default: 0.5,
        min: 0,
        max: 1,
        doc: "Upward speed is multiplied by this once when jump is released while rising.",
      }),
      apexSpeedThreshold: field.number({
        default: 0.8,
        min: 0,
        unit: "m/s",
        doc: "Apex hang applies while |vertical speed| is below this and jump is held.",
      }),
      apexGravityMultiplier: field.number({ default: 0.5, min: 0, max: 1 }),
      coyoteTime: field.number({ default: 0.1, min: 0, unit: "s" }),
      bufferTime: field.number({ default: 0.12, min: 0, unit: "s" }),
      airJumps: field.integer({ default: 0, min: 0, max: 3, doc: "1 = double jump." }),
      airJumpHeight: field.number({ default: d.airJumpHeight, min: 0, unit: "m" }),
      dropThroughTime: field.number({
        default: 0.25,
        min: 0,
        unit: "s",
        doc: "One-way platforms are ignored this long after down + jump.",
      }),
    }),
    wall: field.object({
      enabled: field.boolean({ default: d.wallEnabled, doc: "Platformer mode only." }),
      slideSpeed: field.number({
        default: 2.5,
        min: 0,
        unit: "m/s",
        doc: "Max fall speed while pressing into a wall.",
      }),
      jumpHeight: field.number({ default: 1.8, min: 0, unit: "m" }),
      jumpAwaySpeed: field.number({ default: 6, min: 0, unit: "m/s" }),
      inputLockTime: field.number({
        default: 0.15,
        min: 0,
        unit: "s",
        doc: "Horizontal input is ignored this long after a wall jump.",
      }),
    }),
    dash: field.object({
      enabled: field.boolean({ default: d.dashEnabled }),
      speed: field.number({ default: 16, min: 0, unit: "m/s" }),
      duration: field.number({ default: 0.18, min: 0.01, unit: "s" }),
      cooldown: field.number({ default: 0.5, min: 0, unit: "s", doc: "From dash start." }),
      airDashes: field.integer({
        default: 1,
        min: 0,
        max: 3,
        doc: "Dashes allowed before landing again.",
      }),
    }),
  };
}

/** Kinematic mover with game-feel knobs (Rapier character controller underneath). */
export const CharacterController = defineComponent("characterController", {
  doc:
    "Kinematic mover with game-feel knobs (Rapier character controller underneath). Needs transform; characterIntent and characterState are added automatically.",
  fields: {
    layer: field.string({ default: "player", maxLength: 32 }),
    height: field.number({
      default: 1.0,
      min: 0.2,
      max: 10,
      unit: "m",
      doc: "Capsule total height; feet at transform.position.y - height/2.",
    }),
    radius: field.number({ default: 0.3, min: 0.05, max: 5, unit: "m" }),
    slopeLimitDeg: field.number({
      default: 45,
      min: 0,
      max: 89,
      unit: "deg",
      doc: "Steepest walkable slope; steeper slopes block and slide.",
    }),
    stepHeight: field.number({
      default: 0.3,
      min: 0,
      max: 1,
      unit: "m",
      doc: "Highest step walked up without jumping.",
    }),
    snapDistance: field.number({
      default: 0.2,
      min: 0,
      max: 1,
      unit: "m",
      doc: "Keeps the character on the ground going down slopes and steps.",
    }),
    pushMass: field.number({
      default: 40,
      min: 0,
      unit: "kg",
      doc: "Mass used to push dynamic bodies; 0 = never push.",
    }),
    mass: field.number({
      default: 40,
      min: 0.1,
      unit: "kg",
      doc:
        "The character's own mass for applyImpulse (velocity change = impulse / mass). Independent of pushMass.",
    }),
    inheritPlatformVelocity: field.boolean({
      default: true,
      doc:
        "Leaving a moving platform (jump, walk-off, drop-through) adds its velocity to the character's.",
    }),
    movement: field.variant("mode", {
      platformer: movementKnobs(PLATFORMER_DEFAULTS),
      topDown: movementKnobs(TOP_DOWN_DEFAULTS),
      thirdPerson: movementKnobs(THIRD_PERSON_DEFAULTS),
    }, {
      default: "platformer",
      doc:
        "platformer: X-axis run, Z lane, wall slide/jump. topDown / thirdPerson: camera-relative XZ movement.",
    }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    characterController: ComponentData<typeof CharacterController>;
  }
}

/**
 * Internal: false when the capsule cannot be built, total height below 2 × radius (TAE6201). The
 * one rule both backends use (not exported from mod.ts).
 */
export function characterShapeValid(
  data: Readonly<Pick<ComponentData<typeof CharacterController>, "height" | "radius">>,
): boolean {
  return data.height >= 2 * data.radius;
}

/** Full Component data of each mode with its defaults, for docs, tests and spreading into spawn data. */
export const CHARACTER_DEFAULTS: {
  readonly platformer: ComponentData<typeof CharacterController>;
  readonly topDown: ComponentData<typeof CharacterController>;
  readonly thirdPerson: ComponentData<typeof CharacterController>;
} = Object.freeze({
  platformer: createData(CharacterController.fields, { movement: { mode: "platformer" } }),
  topDown: createData(CharacterController.fields, { movement: { mode: "topDown" } }),
  thirdPerson: createData(CharacterController.fields, { movement: { mode: "thirdPerson" } }),
});
