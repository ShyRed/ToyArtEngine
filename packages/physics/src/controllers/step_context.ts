/**
 * Shared types and the per-character runtime record of the Character Controller state machine
 * (M02 contract §5.5). Everything a character remembers between Ticks lives in Component data;
 * {@link CharacterRuntime} only holds derived caches (the jump numbers), the reused move request
 * and result, and scratch vectors, so re-stepping a Tick from copied Component data is idempotent
 * (invariant P7).
 *
 * @module
 */

import type { ComponentData, EntityId, EventData, Quat, TickTime, Vec2, Vec3 } from "@toyart/core";
import type {
  CharacterMoveRequest,
  CharacterMoveResult,
  PhysicsBackend,
} from "../backend/physics_backend.ts";
import type { CharacterJumped, CharacterLanded } from "../character_events.ts";
import type { CharacterController } from "../components/character_controller.ts";
import type { CharacterIntent } from "../components/character_intent.ts";
import type { CharacterState } from "../components/character_state.ts";
import type { PhysicsAssists } from "../assists.ts";
import { jumpPhysics } from "../jump_physics.ts";
import { FloatQuat, FloatVec3 } from "../sync/float_vectors.ts";
import { timer } from "@toyart/core";

/** Component data of `characterController`. */
export type CharacterControllerData = ComponentData<typeof CharacterController>;
/** Component data of `characterState`. */
export type CharacterStateData = ComponentData<typeof CharacterState>;
/** Component data of `characterIntent`. */
export type CharacterIntentData = ComponentData<typeof CharacterIntent>;
/** The active movement knobs (`characterController.movement`, any mode). */
export type MovementKnobs = CharacterControllerData["movement"];

/** The two backend calls the state machine makes (Rapier or the fake behind them). */
export type CharacterMover = Pick<PhysicsBackend, "moveCharacter" | "readDrivenPoses">;

/** Where character events go (`ctx.events` of physics.controllers, or a test collector). */
export interface CharacterEventSink {
  emit(name: "characterLanded", payload: EventData<typeof CharacterLanded>): void;
  emit(name: "characterJumped", payload: EventData<typeof CharacterJumped>): void;
}

/** What every character of one Tick shares. */
export interface CharacterStepEnv {
  /** Time of the Tick being simulated (`T` = time.tick). */
  readonly time: TickTime;
  /** Fixed delta, s. */
  readonly dt: number;
  readonly mover: CharacterMover;
  readonly events: CharacterEventSink;
  /** True in the sideScroller Perspective: every character is Z-locked (§5.2). */
  readonly sideScroller: boolean;
  /** True when the Entity's collider is a one-way collider (drop-through, §5.5 step 6). */
  isOneWay(entity: EntityId): boolean;
  /**
   * Since M18 (A11Y-07, §13.6): the window scales of this character. `physics.assists` for a
   * Player-input controller, `DEFAULT_PHYSICS_ASSISTS` for every other one.
   */
  readonly assists: Readonly<PhysicsAssists>;
}

/** One character of one Tick: its Component data and poses. */
export interface CharacterStepIO {
  readonly entity: EntityId;
  readonly controller: Readonly<CharacterControllerData>;
  readonly intent: Readonly<CharacterIntentData>;
  readonly state: CharacterStateData;
  /** Origin-relative capsule center at the start of the Tick. */
  readonly position: Readonly<Vec3>;
  /** World Position y of the capsule center at the start of the Tick (`groundY`). */
  readonly worldY: number;
  /** Output: origin-relative capsule center after the move (the body's next translation). */
  readonly nextPosition: Vec3;
}

/** The move request with writable fields (the backend sees it as a CharacterMoveRequest). */
interface MutableMoveRequest extends CharacterMoveRequest {
  entity: EntityId;
  carrier: EntityId | null;
  lockZ: boolean;
  readonly desired: Vec3;
  readonly carry: Vec3;
}

/** A zero vector (never written). */
export const ZERO_VEC3: Readonly<Vec3> = new FloatVec3();

/**
 * Copies `from` into Component data `out`, writing only the components that changed: a Component's
 * `{ x, y, z }` object may box every fractional write (V8 shape sharing), and most Ticks change
 * nothing (a character at full speed, standing still, on flat ground).
 */
export function copyChanged(out: Vec3, from: Readonly<Vec3>): void {
  if (out.x !== from.x) out.x = from.x;
  if (out.y !== from.y) out.y = from.y;
  if (out.z !== from.z) out.z = from.z;
}

/** Per-character derived caches and scratch, created once per character (no per-Tick allocation). */
export class CharacterRuntime {
  /** Fixed delta of this Tick, s. */
  dt = 0;
  /** Rising gravity and launch speed of the main jump (§5.4). */
  gravity = 0;
  jumpSpeed = 0;
  /** Timing windows in Ticks: W(bufferTime), W(coyoteTime) (§5.5), scaled by `env.assists`. */
  bufferTicks = 0;
  coyoteTicks = 0;
  /** The carrier's yaw delta this Tick, degrees (0 without a carrier). */
  carrierYawDeg = 0;
  /** Z translation locked this Tick: platformer mode or the sideScroller Perspective (§5.2). */
  lockZ = false;
  /** The inputs the derived numbers above were computed from. */
  private jumpHeight = NaN;
  private jumpTimeToApex = NaN;
  private bufferSeconds = NaN;
  private coyoteSeconds = NaN;
  private preparedDelta = NaN;
  /** One-way predicate context of the current move (§6.2). */
  oneWayVelocityY = 0;
  oneWayDropThrough = false;
  readonly request: MutableMoveRequest;
  readonly result: CharacterMoveResult = {
    applied: new FloatVec3(),
    kccGrounded: false,
    ground: null,
    groundNormal: new FloatVec3(0, 1, 0),
    groundIsOneWay: false,
    groundIsDriven: false,
    wallNormalX: 0,
    ceiling: false,
    laneClamped: false,
  };
  readonly move: Vec2 = { x: 0, y: 0 };
  readonly wish: Vec3 = new FloatVec3();
  readonly velocity: Vec3 = new FloatVec3();
  readonly carrierVelocity: Vec3 = new FloatVec3();
  readonly landingVelocity: Vec3 = new FloatVec3();
  readonly c0: Vec3 = new FloatVec3();
  readonly q0: Quat = new FloatQuat();
  readonly c1: Vec3 = new FloatVec3();
  readonly q1: Quat = new FloatQuat();
  readonly dq: Quat = new FloatQuat();
  /** Unit direction of a dash that starts this Tick. */
  readonly dashDirection: Vec3 = new FloatVec3();
  /** Origin-relative capsule center after this Tick's move. */
  readonly after: Vec3 = new FloatVec3();

  constructor(entity: EntityId) {
    const ignoreOneWay = (_collider: number): boolean =>
      this.oneWayVelocityY > 0 || this.oneWayDropThrough;
    this.request = {
      entity,
      desired: new FloatVec3(),
      carry: new FloatVec3(),
      carrier: null,
      lockZ: false,
      ignoreOneWay,
    };
  }

  /**
   * Sets `dt` and `lockZ` and refreshes the derived numbers when their inputs changed:
   * `jumpPhysics(height, timeToApex, dt)` and the windows (§5.4: computed only on change, no
   * per-Tick allocation).
   */
  prepare(knobs: Readonly<MovementKnobs>, env: CharacterStepEnv): void {
    const jump = knobs.jump;
    const dt = env.dt;
    this.dt = dt;
    this.lockZ = knobs.mode === "platformer" || env.sideScroller;
    if (
      dt !== this.preparedDelta || jump.height !== this.jumpHeight ||
      jump.timeToApex !== this.jumpTimeToApex
    ) {
      const physics = jumpPhysics(jump.height, jump.timeToApex, dt);
      this.gravity = physics.gravity;
      this.jumpSpeed = physics.speed;
      this.jumpHeight = jump.height;
      this.jumpTimeToApex = jump.timeToApex;
    }
    // Jump Assist (M18 §13.6) widens both windows of Player-input controllers.
    const bufferSeconds = jump.bufferTime * env.assists.jumpBufferScale;
    const coyoteSeconds = jump.coyoteTime * env.assists.coyoteTimeScale;
    if (
      dt !== this.preparedDelta || bufferSeconds !== this.bufferSeconds ||
      coyoteSeconds !== this.coyoteSeconds
    ) {
      this.bufferTicks = timer.windowTicks(env.time, bufferSeconds);
      this.coyoteTicks = timer.windowTicks(env.time, coyoteSeconds);
      this.bufferSeconds = bufferSeconds;
      this.coyoteSeconds = coyoteSeconds;
    }
    this.preparedDelta = dt;
  }
}
