/**
 * The Rapier side of physics events (M02 contract §4.8 rules 1, 2 and 6): drains Rapier's event
 * queue into the per-type buffers (handles resolved through the slot map, dead handles dropped),
 * keeps the raw table of active pairs, and synthesizes exits when a slot is removed or rebuilt.
 *
 * An exit whose enter is still waiting in the buffers (not delivered by a `physics.step` yet: an
 * enter from `settle()` followed by a despawn, a rebuild or a move out before the next step)
 * removes that enter instead of being recorded: neither is emitted, so one delivery never holds an
 * enter and the exit that ends it (M02 contract §4.8, implementation note).
 *
 * The emitted-pair table, sorting and caps are backend-independent and live in
 * `systems/event_delivery.ts`.
 *
 * @module
 */

import type { EntityId } from "@toyart/core";
import type { PhysicsEventBuffers } from "./physics_backend.ts";
import {
  createEventBuffers,
  EXIT_REASON,
  pushImpact,
  pushPair,
  removePendingPair,
} from "../sync/event_buffers.ts";
import type { RapierSlot } from "./rapier_slots.ts";
import type { EventQueue, RapierVector, TempContactForceEvent } from "./rapier_types.ts";

/**
 * EntityIds stay below 2^26 in M02 (§4.8 rule 7), so `a * 2^26 + b` is a unique pair key. The
 * backend logs TAE6006 once when an Entity at or above it gets a physics body.
 */
export const PAIR_KEY_FACTOR = 2 ** 26;

/** Numeric key of an ordered pair. */
export function pairKey(first: EntityId, second: EntityId): number {
  return first * PAIR_KEY_FACTOR + second;
}

/** A pair Rapier reported as started and not yet stopped (raw, before the cap). */
interface RawPair {
  readonly first: EntityId;
  readonly second: EntityId;
  readonly trigger: boolean;
}

/** Drains Rapier events and tracks raw pairs for synthesized exits. */
export class RapierEventTracker {
  readonly buffers: PhysicsEventBuffers = createEventBuffers();
  readonly #raw = new Map<number, RawPair>();
  readonly #slotOfCollider: (handle: number) => RapierSlot | undefined;
  readonly #force: RapierVector = { x: 0, y: 0, z: 0 };
  // Bound once (no closure per drain).
  readonly #onCollision = (handle1: number, handle2: number, started: boolean): void =>
    this.#collision(handle1, handle2, started);
  readonly #onForce = (event: TempContactForceEvent): void => this.#impact(event);

  constructor(slotOfCollider: (handle: number) => RapierSlot | undefined) {
    this.#slotOfCollider = slotOfCollider;
  }

  /** Number of raw active pairs (tests). */
  get activePairs(): number {
    return this.#raw.size;
  }

  /** Drain the queue after a world.step (rule 1). */
  drain(queue: EventQueue): void {
    queue.drainCollisionEvents(this.#onCollision);
    queue.drainContactForceEvents(this.#onForce);
  }

  /**
   * Record exits for every raw pair `slot` is in (rule 2): "despawned" when its Entity is no longer
   * alive, "disabled" when it is (collider removed or rebuilt). Call after the slot left the maps.
   */
  synthesizeExits(slot: RapierSlot, alive: boolean): void {
    if (this.#raw.size === 0) return;
    const id = slot.entity;
    const reason = alive ? EXIT_REASON.disabled : EXIT_REASON.despawned;
    for (const [key, pair] of this.#raw) {
      if (pair.first !== id && pair.second !== id) continue;
      this.#raw.delete(key);
      this.#exit(pair.first, pair.second, pair.trigger, reason);
    }
  }

  /**
   * `slot` turned `contactEvents` off: end ("disabled") each of its raw contact pairs whose other
   * collider has no `contactEvents` either, since Rapier may never report their stop.
   */
  synthesizeContactExits(slot: RapierSlot, slotOf: (entity: EntityId) => RapierSlot | undefined) {
    if (this.#raw.size === 0) return;
    const id = slot.entity;
    for (const [key, pair] of this.#raw) {
      if (pair.trigger || (pair.first !== id && pair.second !== id)) continue;
      const other = slotOf(pair.first === id ? pair.second : pair.first);
      if (slot.contactEvents || other?.contactEvents === true) continue;
      this.#raw.delete(key);
      this.#exit(pair.first, pair.second, false, EXIT_REASON.disabled);
    }
  }

  /** Synthesize "disabled" exits for every raw pair (failure rebuild, §7.5). */
  synthesizeAllExits(): void {
    for (const pair of this.#raw.values()) {
      this.#exit(pair.first, pair.second, pair.trigger, EXIT_REASON.disabled);
    }
    this.#raw.clear();
  }

  /** Forget the raw pairs (reset: the World is empty; pending exits stay in the buffers). */
  clearRaw(): void {
    this.#raw.clear();
  }

  #collision(handle1: number, handle2: number, started: boolean): void {
    const s1 = this.#slotOfCollider(handle1);
    const s2 = this.#slotOfCollider(handle2);
    // A handle with no live slot: its removal already synthesized the exit (rule 1).
    if (s1 === undefined || s2 === undefined || s1 === s2) return;
    // Two sensors emit nothing (rule 6).
    if (s1.sensor && s2.sensor) return;
    let first: EntityId;
    let second: EntityId;
    const trigger = s1.sensor || s2.sensor;
    if (trigger) {
      first = s1.sensor ? s1.entity : s2.entity;
      second = s1.sensor ? s2.entity : s1.entity;
    } else {
      // Character Controllers' own contacts live in characterState, not in contact events.
      if (s1.character || s2.character) return;
      first = s1.entity < s2.entity ? s1.entity : s2.entity;
      second = s1.entity < s2.entity ? s2.entity : s1.entity;
      // A pair that started while one of them had contactEvents still ends (the stop is kept).
      if (started && !s1.contactEvents && !s2.contactEvents) return;
    }
    const key = pairKey(first, second);
    if (started) {
      if (this.#raw.has(key)) return;
      this.#raw.set(key, { first, second, trigger });
      pushPair(trigger ? this.buffers.triggerEntered : this.buffers.contactStarted, first, second);
    } else {
      if (!this.#raw.delete(key)) return;
      this.#exit(first, second, trigger, EXIT_REASON.left);
    }
  }

  /** Record the exit of a raw pair, or cancel its enter when that is still undelivered. */
  #exit(first: EntityId, second: EntityId, trigger: boolean, reason: number): void {
    const buffers = this.buffers;
    if (
      removePendingPair(trigger ? buffers.triggerEntered : buffers.contactStarted, first, second)
    ) {
      return;
    }
    pushPair(trigger ? buffers.triggerExited : buffers.contactEnded, first, second, reason);
  }

  #impact(event: TempContactForceEvent): void {
    const s1 = this.#slotOfCollider(event.collider1());
    const s2 = this.#slotOfCollider(event.collider2());
    if (s1 === undefined || s2 === undefined || s1 === s2) return;
    if (s1.sensor || s2.sensor || s1.character || s2.character) return;
    const magnitude = event.totalForceMagnitude();
    if (!(magnitude > 0)) return;
    // Rapier's total force acts on collider1; the payload points from a toward b.
    const force = event.totalForce(this.#force);
    const sign = s1.entity < s2.entity ? 1 : -1;
    pushImpact(
      this.buffers.contactImpact,
      Math.min(s1.entity, s2.entity),
      Math.max(s1.entity, s2.entity),
      magnitude,
      (sign * force.x) / magnitude,
      (sign * force.y) / magnitude,
      (sign * force.z) / magnitude,
    );
  }
}
