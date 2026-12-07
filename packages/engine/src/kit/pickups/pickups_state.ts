/**
 * Per-World runtime state of the kit's collectibles (M16 contract §5) that is not Component data:
 * collectibles hidden by the kit (awaiting the server's answer or a local respawn) with their
 * stashed colliders, authored positions (a magnet moves them), body kinds a magnet changed, and
 * answers from Frame code (PickUp results, ItemPickedUp events) applied at the next Tick. Kept
 * outside the World in a WeakMap, so one Plugin object can serve several Games.
 *
 * @module
 */

import type { ComponentTypes, EntityId, Vec3, World } from "@toyart/core";
import { LinkedSubscriptions } from "../combat/linked_subscriptions.ts";

/** A pickup answer or event to apply at the next Tick. */
export type PickupNews =
  | { readonly kind: "confirmed"; readonly entity: EntityId; readonly actor: EntityId }
  | {
    readonly kind: "rejected";
    readonly entity: EntityId;
    readonly actor: EntityId;
    readonly code: string;
    /** The localized error text for the toast. */
    readonly text: string;
  }
  | { readonly kind: "pickedUpElsewhere"; readonly netId: number; readonly playerId: number };

/** What the kit knows about one collectible it touched. */
export interface CollectibleRecord {
  /** Where it was authored (a magnet moves it; a respawn puts it back). */
  readonly home: Vec3;
  /** The body kind before a magnet made it kinematic, or null while not pulled. */
  pulledKind: ComponentTypes["rigidBody"]["kind"] | null;
  /** Hidden by the kit: awaiting the server's answer or its respawn. */
  inactive: boolean;
  /** The collider removed while hidden, or null. */
  stashedCollider: ComponentTypes["collider"] | null;
  /** The Tick it respawns (offline with respawnS > 0), or -1. */
  respawnTick: number;
  /** After the server refused a pickup: not collected again before this Tick (-1 = no wait). */
  retryTick: number;
  /** The item and count of the pickup in flight (for itemCollected/itemRejected). */
  item: string;
  count: number;
}

/** The collectibles runtime of one World. */
export interface PickupsRuntime {
  readonly records: Map<EntityId, CollectibleRecord>;
  /** Answers from Frame code since the last Tick. */
  readonly news: PickupNews[];
  /** Collectibles hidden until their local respawn Tick. */
  readonly respawning: EntityId[];
  /** Confirmed pickups still hidden until replication despawns them (their records are kept). */
  readonly awaitingDespawn: EntityId[];
  /** The `ItemPickedUp` subscription of the linked Game. */
  readonly subscriptions: LinkedSubscriptions;
  /** The Tick `records` was last swept of despawned Entities. */
  prunedTick: number;
}

const runtimes = new WeakMap<World, PickupsRuntime>();

/** The collectibles runtime of `world`, created on first use. */
export function pickupsRuntimeOf(world: World): PickupsRuntime {
  let runtime = runtimes.get(world);
  if (runtime === undefined) {
    runtime = {
      records: new Map(),
      news: [],
      respawning: [],
      awaitingDespawn: [],
      subscriptions: new LinkedSubscriptions(),
      prunedTick: 0,
    };
    runtimes.set(world, runtime);
  }
  return runtime;
}

/** The record of a collectible, created (with its current position as home) on first use. */
export function recordOf(
  runtime: PickupsRuntime,
  id: EntityId,
  position: Readonly<Vec3>,
): CollectibleRecord {
  let record = runtime.records.get(id);
  if (record === undefined) {
    record = {
      home: { x: position.x, y: position.y, z: position.z },
      pulledKind: null,
      inactive: false,
      stashedCollider: null,
      respawnTick: -1,
      retryTick: -1,
      item: "",
      count: 0,
    };
    runtime.records.set(id, record);
  }
  return record;
}

/** Ends the subscriptions and forgets the runtime (Plugin teardown). */
export function disposePickupsRuntime(world: World): void {
  runtimes.get(world)?.subscriptions.dispose();
  runtimes.delete(world);
}
