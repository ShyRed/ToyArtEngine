/**
 * What the Rapier backend's helper modules (bodies, joints, queries, debug) see of the backend:
 * the module, the current World, the slot map, the layer table, the logger and the current
 * Floating Origin and Perspective. Implemented by `RapierBackend`.
 *
 * @module
 */

import type { EntityId, Logger, Perspective, Vec3 } from "@toyart/core";
import type { LayerTable } from "../collision_layers.ts";
import type { RapierSlot } from "./rapier_slots.ts";
import type { RapierModule, RapierWorld, RigidBody } from "./rapier_types.ts";

/** Counters kept up to date at creation and removal (stats). */
export interface RapierCounts {
  bodies: number;
  colliders: number;
  characters: number;
  joints: number;
  oneWay: number;
}

/** The backend as its helper modules use it. */
export interface RapierHost {
  readonly rapier: RapierModule;
  /** Replaced by reset() and the failure rebuild: read it per use. */
  readonly world: RapierWorld;
  readonly slots: Map<EntityId, RapierSlot>;
  readonly layers: LayerTable;
  readonly log: Logger;
  readonly counts: RapierCounts;
  /** Floating Origin position (World Position of Rapier's origin). */
  readonly origin: Readonly<Vec3>;
  readonly perspective: Perspective;
  readonly perspectiveVersion: number;
  /** Rapier's timestep (Math.fround(fixedDelta)). */
  readonly timestep: number;
  isAlive(entity: EntityId): boolean;
  /** Does the live Entity have rigidBody (a joint target candidate)? */
  hasBodyComponents(entity: EntityId): boolean;
  /** The shared fixed body joints with `other: null` attach to (created on first use). */
  anchorBody(): RigidBody;
  /** The slot owning a collider handle (undefined for removed handles). */
  slotOfCollider(handle: number): RapierSlot | undefined;
  /** Map a slot's collider handle (after creating its collider). */
  registerCollider(slot: RapierSlot): void;
  /**
   * Slots of bodies built with `startAsleep` since the last step, and (M13) of bodies asleep at a
   * Floating Origin shift (their `sleepPending` is set): put back to sleep after the next step.
   */
  readonly createdAsleep: RapierSlot[];
  /**
   * A body was moved outside a step (teleport): its colliders are brought to the new pose before
   * the next character move, query or one-way top (in `refreshOneWayTops`).
   */
  markBodyMoved(): void;
  /** The slot's `contactEvents` was just turned off: end its contact pairs (synthesized exits). */
  contactEventsTurnedOff(slot: RapierSlot): void;
}
