/**
 * The Rapier side of the physics debug view (PHY-20; M02 contract §6.6): primitives from slot data
 * (the shape physics built, the pose read into reused targets), Rapier's allocating `debugRender()`
 * only for convex hulls, trimeshes and heightfields, and solver contact points of awake pairs.
 * Positions are origin-relative; `physics.debugDraw` converts them.
 *
 * @module
 */

import { type Quat, quat, type Vec3, vec3 } from "@toyart/core";
import type { DebugBodyClass, DebugVisitor } from "./physics_backend.ts";
import type { RapierHost } from "./rapier_host.ts";
import type { RapierSlot } from "./rapier_slots.ts";
import type { Collider, TempContactManifold } from "./rapier_types.ts";

const colliderPosition: Vec3 = { x: 0, y: 0, z: 0 };
const colliderRotation: Quat = { x: 0, y: 0, z: 0, w: 1 };
const partPosition: Vec3 = { x: 0, y: 0, z: 0 };
const partRotation: Quat = { x: 0, y: 0, z: 0, w: 1 };
const from: Vec3 = { x: 0, y: 0, z: 0 };
const to: Vec3 = { x: 0, y: 0, z: 0 };
const contactPoint: Vec3 = { x: 0, y: 0, z: 0 };

/** How a slot is colored (§6.6). */
export function debugBodyClass(slot: RapierSlot): DebugBodyClass {
  switch (slot.kind) {
    case "character":
      return "character";
    case "kinematicPosition":
    case "kinematicVelocity":
      return "driven";
    case "dynamic":
      return slot.body !== null && slot.body.isSleeping() ? "sleeping" : "dynamic";
    default:
      return "static";
  }
}

/** Visit every collider of the World (and up to `maxContacts` contact points). */
export function visitRapierDebug(
  host: RapierHost,
  visitor: DebugVisitor,
  maxContacts: number,
): void {
  for (const slot of host.slots.values()) {
    const collider = slot.collider;
    if (collider === null) continue;
    const bodyClass = debugBodyClass(slot);
    if (slot.points !== null) {
      visitRendered(host, slot, collider, bodyClass, visitor);
      continue;
    }
    collider.translation(colliderPosition);
    collider.rotation(colliderRotation);
    for (const part of slot.parts) {
      vec3.applyQuat(partPosition, part.position, colliderRotation);
      vec3.add(partPosition, partPosition, colliderPosition);
      quat.multiply(partRotation, colliderRotation, part.rotation);
      visitor.shape(
        slot.entity,
        part.kind,
        partPosition,
        partRotation,
        part.size,
        bodyClass,
        slot.sensor,
        slot.oneWay,
      );
    }
  }
  if (maxContacts > 0) visitContacts(host, visitor, maxContacts);
}

/** Hulls, trimeshes and heightfields: Rapier's debugRender segments of this collider only. */
function visitRendered(
  host: RapierHost,
  slot: RapierSlot,
  collider: Collider,
  bodyClass: DebugBodyClass,
  visitor: DebugVisitor,
): void {
  const handle = collider.handle;
  const buffers = host.world.debugRender(undefined, (c) => c.handle === handle);
  const v = buffers.vertices;
  for (let i = 0; i + 5 < v.length; i += 6) {
    from.x = v[i];
    from.y = v[i + 1];
    from.z = v[i + 2];
    to.x = v[i + 3];
    to.y = v[i + 4];
    to.z = v[i + 5];
    visitor.line(from, to, bodyClass, slot.sensor, slot.oneWay);
  }
}

/** Solver contact points of pairs involving an awake dynamic body, at most `maxContacts`. */
function visitContacts(host: RapierHost, visitor: DebugVisitor, maxContacts: number): void {
  let remaining = maxContacts;
  const world = host.world;
  for (const slot of host.slots.values()) {
    if (remaining <= 0) return;
    const collider = slot.collider;
    if (!slot.dynamic || collider === null || slot.body === null || slot.body.isSleeping()) {
      continue;
    }
    world.contactPairsWith(collider, (other) => {
      if (remaining <= 0) return;
      world.contactPair(collider, other, (manifold: TempContactManifold) => {
        const count = manifold.numSolverContacts();
        for (let i = 0; i < count && remaining > 0; i++) {
          const point = manifold.solverContactPoint(i, contactPoint);
          if (point === null) continue;
          visitor.contact(point);
          remaining--;
        }
      });
    });
  }
}
