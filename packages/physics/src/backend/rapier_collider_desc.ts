/**
 * Rapier collider descriptors from `collider` Component data (PHY-03, PHY-06, PHY-07, PHY-14; M02
 * contract §4.4): shape, sensor, material and combine rules, active events, the contact force
 * threshold, the one-way hook and sensor collision types. Shape problems are logged (TAE6102,
 * TAE6106) and leave the slot's `refusal`.
 *
 * @module
 */

import type { Entity } from "@toyart/core";
import { physicsErrors } from "../physics_errors.ts";
import { meshOf } from "../sync/slot_record.ts";
import type { RapierHost } from "./rapier_host.ts";
import { buildShape } from "./rapier_shapes.ts";
import type { RapierSlot } from "./rapier_slots.ts";
import type { ColliderDesc } from "./rapier_types.ts";

/** The collider desc of `entity.collider` with every §4.4 setting, or null after logging. */
export function colliderDesc(
  host: RapierHost,
  slot: RapierSlot,
  entity: Entity,
  dynamic: boolean,
): ColliderDesc | null {
  const collider = entity.collider!;
  const built = buildShape(
    host.rapier,
    slot,
    collider,
    meshOf(entity),
    entity.transform!.scale,
    dynamic,
  );
  if (built.desc === null) {
    slot.refusal = built.code;
    if (built.code === "TAE6106") {
      host.log.error(physicsErrors.colliderAutoFitWithoutMesh({ entity: slot.entity }));
    } else {
      host.log.error(
        physicsErrors.invalidColliderShape({ entity: slot.entity, reason: built.reason }),
      );
    }
    return null;
  }
  const { ActiveHooks, ActiveCollisionTypes } = host.rapier;
  const desc = built.desc
    .setSensor(collider.sensor)
    .setDensity(collider.density)
    .setFriction(collider.friction)
    .setRestitution(collider.restitution)
    .setFrictionCombineRule(combineRule(host, collider.frictionCombine))
    .setRestitutionCombineRule(combineRule(host, collider.restitutionCombine))
    .setActiveEvents(activeEvents(host, collider))
    .setContactForceEventThreshold(collider.impactThreshold);
  if (collider.oneWay) desc.setActiveHooks(ActiveHooks.FILTER_CONTACT_PAIRS);
  if (collider.sensor) {
    desc.setActiveCollisionTypes(
      ActiveCollisionTypes.DEFAULT | ActiveCollisionTypes.KINEMATIC_FIXED,
    );
  }
  return desc;
}

/** ActiveEvents of a collider (§4.4). */
export function activeEvents(
  host: RapierHost,
  collider: NonNullable<Entity["collider"]>,
): number {
  const { ActiveEvents } = host.rapier;
  let events = ActiveEvents.NONE as number;
  if (collider.sensor || collider.contactEvents) events |= ActiveEvents.COLLISION_EVENTS;
  if (collider.impactThreshold > 0) events |= ActiveEvents.CONTACT_FORCE_EVENTS;
  return events;
}

/** Rapier combine rule of a Component combine name. */
export function combineRule(host: RapierHost, name: string): 0 | 1 | 2 | 3 {
  const rule = host.rapier.CoefficientCombineRule;
  switch (name) {
    case "min":
      return rule.Min;
    case "multiply":
      return rule.Multiply;
    case "max":
      return rule.Max;
    default:
      return rule.Average;
  }
}
