/**
 * System `physics.debugDraw` (postTick; after `physics.writeback`; M02 contract §6.6): draws
 * colliders, sensors, one-way arrows, character rays, platform paths, joints and contacts into
 * `ctx.debug`, only while `debugDraw.enabled && physics.debugView`. Shapes come from slot data
 * (the backend's visitor); with only primitive colliders nothing is allocated per Tick except the
 * contact iteration (debug only, outside the PERF-05 gates).
 *
 * @module
 */

import {
  type ColorRef,
  type DebugDraw,
  defineSystem,
  type EntityId,
  type Quat,
  type Vec3,
  vec3,
  type World,
} from "@toyart/core";
import type { DebugBodyClass, DebugVisitor } from "../backend/physics_backend.ts";
import type { PhysicsWorldState } from "../physics_world_state.ts";
import { toWorldPosition } from "../sync/origin_convert.ts";
import { characterLocksZ } from "../sync/axis_locks.ts";

/** Debug view colors (§6.6). */
export const PHYSICS_DEBUG_COLORS = Object.freeze(
  {
    static: "#9A9A9A",
    dynamic: "#4FA3FF",
    sleeping: "#2D5E8F",
    driven: "#FFC94F",
    character: "#E7E7E7",
    sensor: "#5CD67A",
    oneWay: "#FF9A3D",
    grounded: "#5CD67A",
    airborne: "#FF5C5C",
    path: "#FFC94F",
    joint: "#B5179E",
    contact: "#FF5CE1",
  } as const,
);

/** Most contact points drawn per Tick. */
export const MAX_DEBUG_CONTACTS = 256;

const CONTACT_HALF = 0.05;
const point: Vec3 = { x: 0, y: 0, z: 0 };
const a: Vec3 = { x: 0, y: 0, z: 0 };
const b: Vec3 = { x: 0, y: 0, z: 0 };
const axis: Vec3 = { x: 0, y: 0, z: 0 };
const side: Vec3 = { x: 0, y: 0, z: 0 };
const front: Vec3 = { x: 0, y: 0, z: 0 };
const top: Vec3 = { x: 0, y: 0, z: 0 };
const bottom: Vec3 = { x: 0, y: 0, z: 0 };
const UP: Readonly<Vec3> = Object.freeze({ x: 0, y: 1, z: 0 });
const RIGHT: Readonly<Vec3> = Object.freeze({ x: 1, y: 0, z: 0 });
const FORWARD: Readonly<Vec3> = Object.freeze({ x: 0, y: 0, z: 1 });

/** The current draw target and origin of the visitor (set before each visit). */
const target = { debug: null as DebugDraw | null, origin: null as Readonly<Vec3> | null };

function colorOf(bodyClass: DebugBodyClass, sensor: boolean, oneWay: boolean): ColorRef {
  if (sensor) return PHYSICS_DEBUG_COLORS.sensor;
  if (oneWay) return PHYSICS_DEBUG_COLORS.oneWay;
  return PHYSICS_DEBUG_COLORS[bodyClass];
}

/** The one visitor (created once): converts to World Positions and draws primitives. */
const visitor: DebugVisitor = {
  shape(
    _entity: EntityId,
    kind: "box" | "sphere" | "capsule" | "cylinder" | "cone",
    position: Readonly<Vec3>,
    rotation: Readonly<Quat>,
    size: Readonly<Vec3>,
    bodyClass: DebugBodyClass,
    sensor: boolean,
    oneWay: boolean,
  ): void {
    const debug = target.debug!;
    const color = colorOf(bodyClass, sensor, oneWay);
    toWorldPosition(point, position, target.origin!);
    switch (kind) {
      case "box":
        debug.orientedBox(point, size, rotation, color);
        break;
      case "sphere":
        debug.sphere(point, size.x, color);
        break;
      case "capsule":
        debug.capsule(point, rotation, size.x, size.y, color);
        break;
      case "cylinder":
      case "cone":
        drawRound(debug, kind, point, rotation, size.x, size.y, color);
        break;
    }
    if (oneWay) {
      vec3.add(a, point, UP);
      debug.arrow(point, a, PHYSICS_DEBUG_COLORS.oneWay);
    }
  },
  line(from, to, bodyClass, sensor, oneWay): void {
    toWorldPosition(a, from, target.origin!);
    toWorldPosition(b, to, target.origin!);
    target.debug!.line(a, b, colorOf(bodyClass, sensor, oneWay));
  },
  contact(contactPoint): void {
    const debug = target.debug!;
    toWorldPosition(point, contactPoint, target.origin!);
    for (let i = 0; i < 3; i++) {
      a.x = point.x - (i === 0 ? CONTACT_HALF : 0);
      a.y = point.y - (i === 1 ? CONTACT_HALF : 0);
      a.z = point.z - (i === 2 ? CONTACT_HALF : 0);
      b.x = point.x + (i === 0 ? CONTACT_HALF : 0);
      b.y = point.y + (i === 1 ? CONTACT_HALF : 0);
      b.z = point.z + (i === 2 ? CONTACT_HALF : 0);
      debug.line(a, b, PHYSICS_DEBUG_COLORS.contact);
    }
  },
};

/** Cylinder: two circles and four lines; cone: the base circle and four lines to the apex. */
function drawRound(
  debug: DebugDraw,
  kind: "cylinder" | "cone",
  center: Readonly<Vec3>,
  rotation: Readonly<Quat>,
  radius: number,
  height: number,
  color: ColorRef,
): void {
  vec3.applyQuat(axis, UP, rotation);
  vec3.applyQuat(side, RIGHT, rotation);
  vec3.applyQuat(front, FORWARD, rotation);
  vec3.addScaled(top, center, axis, height / 2);
  vec3.addScaled(bottom, center, axis, -height / 2);
  debug.circle(bottom, axis, radius, color);
  if (kind === "cylinder") debug.circle(top, axis, radius, color);
  for (let i = 0; i < 4; i++) {
    const dir = i < 2 ? side : front;
    const sign = i % 2 === 0 ? 1 : -1;
    vec3.addScaled(a, bottom, dir, sign * radius);
    if (kind === "cylinder") vec3.addScaled(b, top, dir, sign * radius);
    else vec3.copy(b, top);
    debug.line(a, b, color);
  }
}

/** physics.debugDraw: the physics debug view (PHY-20). */
export const debugSystem = defineSystem({
  phase: "postTick",
  after: ["physics.writeback"],
  doc: "Draws the physics debug view (colliders, sensors, rays, contacts) while it is on.",
  run: (world, ctx) => {
    const state = world.resource("physics") as PhysicsWorldState;
    if (state.backend === null || !state.debugView || !ctx.debug.enabled) return;
    drawPhysicsDebug(world, state, ctx.debug, ctx.time.tick);
  },
});

/**
 * Draws the whole debug view into `debug` (the lifetime of the calling phase): colliders, sensors,
 * one-way arrows and contacts from the backend, character rays, platform paths and joints. Shared
 * by `physics.debugDraw` and `physics.debugHeld` (M08 §15.2). No-op before ready.
 */
export function drawPhysicsDebug(
  world: World,
  state: PhysicsWorldState,
  debug: DebugDraw,
  tick: number,
): void {
  const backend = state.backend;
  if (backend === null) return;
  target.debug = debug;
  target.origin = state.origin.position;
  try {
    backend.visitDebug(visitor, MAX_DEBUG_CONTACTS);
  } catch (cause) {
    state.handleFailure(tick, cause); // reads Rapier colliders: §7.5 recovery
  } finally {
    target.debug = null;
    target.origin = null;
  }
  drawCharacters(world, state, debug);
  drawPathsAndJoints(world, state, debug);
}

/** Ground ray from the feet down snapDistance (green grounded, red airborne); platformer wall rays. */
function drawCharacters(world: World, state: PhysicsWorldState, debug: DebugDraw): void {
  const perspective = world.resource("perspective").current;
  const characters = state.queries.characters.entities;
  for (let i = 0; i < characters.length; i++) {
    const entity = characters[i];
    const controller = entity.characterController;
    const p = entity.transform.position;
    const grounded = entity.characterState?.grounded ?? false;
    a.x = p.x;
    a.y = p.y - controller.height / 2;
    a.z = p.z;
    b.x = a.x;
    b.y = a.y - controller.snapDistance;
    b.z = a.z;
    debug.line(a, b, grounded ? PHYSICS_DEBUG_COLORS.grounded : PHYSICS_DEBUG_COLORS.airborne);
    if (controller.movement.mode !== "platformer" && !characterLocksZ(controller, perspective)) {
      continue;
    }
    const wall = entity.characterState?.wallSide ?? 0;
    for (const sign of [-1, 1]) {
      a.x = p.x;
      a.y = p.y;
      a.z = p.z;
      b.x = p.x + sign * (controller.radius + 0.1);
      b.y = p.y;
      b.z = p.z;
      debug.line(
        a,
        b,
        wall === sign ? PHYSICS_DEBUG_COLORS.airborne : PHYSICS_DEBUG_COLORS.character,
      );
    }
  }
}

/** Platform path polylines and joint anchor lines. */
function drawPathsAndJoints(world: World, state: PhysicsWorldState, debug: DebugDraw): void {
  const platforms = state.queries.platforms.entities;
  for (let i = 0; i < platforms.length; i++) {
    const path = platforms[i].platformPath;
    const points = path.points;
    const segments = path.mode === "loop" ? points.length : points.length - 1;
    for (let s = 0; s < segments; s++) {
      debug.line(points[s], points[(s + 1) % points.length], PHYSICS_DEBUG_COLORS.path);
    }
  }
  const joints = state.queries.joints.entities;
  for (let i = 0; i < joints.length; i++) {
    const entity = joints[i];
    const transform = entity.transform;
    if (transform === undefined) continue;
    const joint = entity.joint;
    vec3.applyQuat(a, joint.anchor, transform.rotation);
    vec3.add(a, a, transform.position);
    if (joint.other === null) {
      vec3.copy(b, joint.otherAnchor);
    } else {
      const other = world.get(joint.other)?.transform;
      if (other === undefined) continue;
      vec3.applyQuat(b, joint.otherAnchor, other.rotation);
      vec3.add(b, b, other.position);
    }
    debug.line(a, b, PHYSICS_DEBUG_COLORS.joint);
  }
}
