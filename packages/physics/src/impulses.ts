/**
 * Impulses, knockback and explosions (PHY-18; M02 contract §6.4). Callable from Tick phases and
 * outside phases: Character Controllers change Component data at once, dynamic bodies get Rapier
 * work queued for the next `physics.step`, in call order, so the helpers are deterministic and
 * never touch Rapier outside the physics Systems (invariant P3).
 *
 * @module
 */

import {
  type Entity,
  type EntityId,
  timer,
  type ValidationProblem,
  type Vec3,
  type World,
} from "@toyart/core";
import type { CollisionLayer } from "./collision_layers.ts";
import { knockbackCharacter, leaveGround } from "./controllers/stun.ts";
import { physicsErrors } from "./physics_errors.ts";
import { checkFiniteNumber, checkFiniteVec, physicsStateOf } from "./physics_helpers_shared.ts";
import { characterLocksZ } from "./sync/axis_locks.ts";
import type {} from "./components/character_state.ts";
import type {} from "./sync/slot_record.ts";

/** Default hit-stun of applyKnockback, s (the hurt reaction of the Storybook table). */
const DEFAULT_KNOCKBACK_STUN = 0.25;
/** Default hit-stun of explode, s. */
const DEFAULT_EXPLODE_STUN = 0.3;
/** Default upward bias of explode push directions. */
const DEFAULT_UPWARD_BIAS = 0.3;

const scratch: Vec3 = { x: 0, y: 0, z: 0 };
const push: Vec3 = { x: 0, y: 0, z: 0 };

function throwIfProblems(helper: string, problems: ValidationProblem[]): void {
  if (problems.length > 0) throw physicsErrors.invalidPhysicsHelperArguments({ helper }, problems);
}

/** The character found by {@link findCharacter} (module scratch, no allocation). */
const character: {
  controller: Entity["characterController"] | null;
  state: Entity["characterState"] | null;
} = { controller: null, state: null };

/** Look up a live Character Controller into the module scratch; false when the Entity is none. */
function findCharacter(world: World, entity: EntityId): boolean {
  const found = world.get(entity);
  character.controller = found?.characterController ?? null;
  character.state = found?.characterState ?? null;
  return character.controller !== null && character.state !== null;
}

/** Zero Z when the found character's Z is locked (lane). */
function lockCharacterZ(world: World, v: Vec3): void {
  const perspective = world.resource("perspective").current;
  if (characterLocksZ(character.controller!, perspective)) v.z = 0;
}

/** Queue body work, or warn TAE6107 when physics is not ready. */
function queue(
  world: World,
  entity: EntityId,
  vector: Readonly<Vec3>,
  kind: 0 | 1,
  helper: string,
): void {
  const state = physicsStateOf(world);
  const backend = state.backend;
  if (backend === null) {
    state.log.warn(physicsErrors.noPhysicsBody({ entity, helper }));
    return;
  }
  if (kind === 0) backend.queueImpulse(entity, vector);
  else backend.queueVelocity(entity, vector);
}

/**
 * Dynamic body: adds an impulse (N·s, World axes), queued and applied in the next physics.step before
 * Rapier steps (locked components zeroed). Character Controller: adds impulse / characterController.mass
 * to characterState.velocity at once (locked components zeroed; pushMass plays no part); when the
 * result moves upward the character leaves the ground at once (no coyote jump afterwards), so a
 * spring or bounce pad lifts a standing character.
 */
export function applyImpulse(world: World, entity: EntityId, impulse: Readonly<Vec3>): void {
  const problems: ValidationProblem[] = [];
  checkFiniteVec(impulse, "impulse", problems);
  throwIfProblems("applyImpulse()", problems);
  if (!findCharacter(world, entity)) return queue(world, entity, impulse, 0, "applyImpulse()");
  const mass = character.controller!.mass;
  scratch.x = impulse.x / mass;
  scratch.y = impulse.y / mass;
  scratch.z = impulse.z / mass;
  lockCharacterZ(world, scratch);
  const velocity = character.state!.velocity;
  velocity.x += scratch.x;
  velocity.y += scratch.y;
  velocity.z += scratch.z;
  if (velocity.y > 0) leaveGround(character.state!);
}

/**
 * Knockback with hit-stun. Character Controller: characterState.velocity := velocity (replaced, so
 * knockback reads the same every time), mode stunned until stunSeconds pass (default 0.25 s, the
 * hurt reaction of the Storybook table), jump/dash state cancelled. Dynamic body: its linear velocity
 * is set to `velocity` at the next physics.step (no stun).
 */
export function applyKnockback(
  world: World,
  entity: EntityId,
  velocity: Readonly<Vec3>,
  stunSeconds: number = DEFAULT_KNOCKBACK_STUN,
): void {
  const problems: ValidationProblem[] = [];
  checkFiniteVec(velocity, "velocity", problems);
  checkFiniteNumber(stunSeconds, "stunSeconds", problems, "nonNegative");
  throwIfProblems("applyKnockback()", problems);
  if (!findCharacter(world, entity)) return queue(world, entity, velocity, 1, "applyKnockback()");
  scratch.x = velocity.x;
  scratch.y = velocity.y;
  scratch.z = velocity.z;
  lockCharacterZ(world, scratch);
  knockbackCharacter(character.state!, scratch, timer.start(world.resource("time"), stunSeconds));
}

/** Options of {@link explode}. */
export interface ExplodeOptions {
  /** m, > 0. */
  readonly radius: number;
  /** Impulse magnitude at the center for dynamic bodies, N·s, falling off linearly to 0 at radius. */
  readonly impulse: number;
  /** Knockback speed at the center for Character Controllers, m/s (linear falloff). Default 0. */
  readonly characterSpeed?: number;
  /** Default 0.3 s. */
  readonly stunSeconds?: number;
  /** Added to every push direction before normalizing, so things pop up. Default 0.3. */
  readonly upwardBias?: number;
  /** Default: every layer except trigger and pickup. */
  readonly layers?: readonly CollisionLayer[];
}

/** Default explode layers per layer list (every layer except trigger and pickup). */
const defaultLayers = new WeakMap<readonly CollisionLayer[], readonly CollisionLayer[]>();
/** Overlap results of explode, reused. */
const hits: EntityId[] = [];

/** Radial push of everything overlapping the sphere (one overlap query, ascending id order). Returns the number of Entities affected. */
export function explode(world: World, center: Readonly<Vec3>, options: ExplodeOptions): number {
  const problems: ValidationProblem[] = [];
  checkFiniteVec(center, "center", problems);
  checkFiniteNumber(options?.radius, "options.radius", problems, "positive");
  checkFiniteNumber(options?.impulse, "options.impulse", problems);
  checkFiniteNumber(options?.characterSpeed ?? 0, "options.characterSpeed", problems);
  checkFiniteNumber(options?.stunSeconds ?? 0, "options.stunSeconds", problems, "nonNegative");
  checkFiniteNumber(options?.upwardBias ?? 0, "options.upwardBias", problems);
  throwIfProblems("explode()", problems);
  const state = physicsStateOf(world);
  let layers = options.layers ?? defaultLayers.get(state.layers);
  if (layers === undefined) {
    layers = state.layers.filter((name) => name !== "trigger" && name !== "pickup");
    defaultLayers.set(state.layers, layers);
  }
  const count = state.overlap({ kind: "sphere", radius: options.radius }, center, hits, { layers });
  const bias = options.upwardBias ?? DEFAULT_UPWARD_BIAS;
  const stun = options.stunSeconds ?? DEFAULT_EXPLODE_STUN;
  const characterSpeed = options.characterSpeed ?? 0;
  let affected = 0;
  for (let i = 0; i < count; i++) {
    const target = world.get(hits[i]);
    if (target?.transform === undefined) continue;
    const isCharacter = target.characterController !== undefined;
    if (!isCharacter && target.rigidBody?.kind !== "dynamic") continue;
    const p = target.transform.position;
    scratch.x = p.x - center.x;
    scratch.y = p.y - center.y;
    scratch.z = p.z - center.z;
    const distance = Math.hypot(scratch.x, scratch.y, scratch.z);
    const falloff = Math.min(1, Math.max(0, 1 - distance / options.radius));
    pushDirection(scratch, distance, bias, push);
    const magnitude = isCharacter ? characterSpeed * falloff : options.impulse * falloff;
    push.x *= magnitude;
    push.y *= magnitude;
    push.z *= magnitude;
    if (isCharacter) applyKnockback(world, target.id, push, stun);
    else applyImpulse(world, target.id, push);
    affected++;
  }
  return affected;
}

/** normalize(normalize(offset) + (0, bias, 0)); straight up when the offset is zero. */
function pushDirection(offset: Readonly<Vec3>, distance: number, bias: number, out: Vec3): void {
  if (distance > 0) {
    out.x = offset.x / distance;
    out.y = offset.y / distance + bias;
    out.z = offset.z / distance;
  } else {
    out.x = 0;
    out.y = 1;
    out.z = 0;
  }
  const length = Math.hypot(out.x, out.y, out.z);
  if (length > 0) {
    out.x /= length;
    out.y /= length;
    out.z /= length;
  } else {
    out.y = 1;
  }
}
