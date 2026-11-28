/**
 * Delivery of trigger and contact events (M02 contract §4.8 rules 2–5), backend-independent: each
 * Tick's buffers are sorted by their pair key (so the result never depends on Rapier's drain
 * order), exits are filtered through the table of pairs whose enter was emitted, enters and impacts
 * are capped after sorting (exits never), and everything is emitted in the fixed order
 * `triggerExited, triggerEntered, contactEnded, contactStarted, contactImpact`.
 *
 * Sorting is an in-place heap sort over the parallel typed arrays (allocation-free); with empty
 * buffers a delivery does no work at all.
 *
 * @module
 */

import type { EntityId, Logger, SystemEvents } from "@toyart/core";
import type { ImpactBuffer, PairBuffer, PhysicsEventBuffers } from "../backend/physics_backend.ts";
import { pairKey } from "../backend/rapier_events.ts";
import { physicsErrors } from "../physics_errors.ts";
import { EXIT_REASON_NAMES } from "../sync/event_buffers.ts";
import type {} from "../contact_events.ts";

/** Compare entries i and j of a buffer: < 0 when i sorts first. */
type Compare = (buffer: PairBuffer, i: number, j: number) => number;

function comparePairs(buffer: PairBuffer, i: number, j: number): number {
  return buffer.first[i] - buffer.first[j] || buffer.second[i] - buffer.second[j] ||
    buffer.reason[i] - buffer.reason[j];
}

function compareImpacts(buffer: PairBuffer, i: number, j: number): number {
  const impacts = buffer as ImpactBuffer;
  return buffer.first[i] - buffer.first[j] || buffer.second[i] - buffer.second[j] ||
    impacts.force[j] - impacts.force[i];
}

function swap(buffer: PairBuffer, i: number, j: number): void {
  const { first, second, reason } = buffer;
  let t = first[i];
  first[i] = first[j];
  first[j] = t;
  t = second[i];
  second[i] = second[j];
  second[j] = t;
  t = reason[i];
  reason[i] = reason[j];
  reason[j] = t;
  const impacts = buffer as Partial<ImpactBuffer>;
  if (impacts.force !== undefined && impacts.direction !== undefined) {
    const f = impacts.force[i];
    impacts.force[i] = impacts.force[j];
    impacts.force[j] = f;
    for (let k = 0; k < 3; k++) {
      const d = impacts.direction[i * 3 + k];
      impacts.direction[i * 3 + k] = impacts.direction[j * 3 + k];
      impacts.direction[j * 3 + k] = d;
    }
  }
}

function siftDown(buffer: PairBuffer, compare: Compare, start: number, end: number): void {
  let root = start;
  for (;;) {
    let child = 2 * root + 1;
    if (child >= end) return;
    if (child + 1 < end && compare(buffer, child, child + 1) < 0) child++;
    if (compare(buffer, root, child) >= 0) return;
    swap(buffer, root, child);
    root = child;
  }
}

/** Sort a buffer ascending by its key (heap sort; equal keys are identical entries). */
export function sortEventBuffer(buffer: PairBuffer, impacts = false): void {
  const n = buffer.count;
  if (n < 2) return;
  const compare = impacts ? compareImpacts : comparePairs;
  for (let start = (n >> 1) - 1; start >= 0; start--) siftDown(buffer, compare, start, n);
  for (let end = n - 1; end > 0; end--) {
    swap(buffer, 0, end);
    siftDown(buffer, compare, 0, end);
  }
}

/** The emitted-pair tables and the cap bookkeeping of one physics World. */
export class EventDelivery {
  readonly #triggers = new Set<number>();
  readonly #contacts = new Set<number>();
  #lastWarnTick = Number.NEGATIVE_INFINITY;
  /** Capped events dropped since the Game started. */
  dropped = 0;

  /** Pairs whose enter was emitted and whose exit was not yet (tests). */
  get activePairs(): number {
    return this.#triggers.size + this.#contacts.size;
  }

  /**
   * Sort, filter, cap and emit this Tick's events, then clear the buffers. `ticksPerSecond` rate
   * limits TAE6302 to once per second of simulated time (deterministic).
   */
  deliver(
    buffers: PhysicsEventBuffers,
    events: SystemEvents<never>,
    cap: number,
    tick: number,
    ticksPerSecond: number,
    log: Logger,
  ): void {
    const { triggerEntered, triggerExited, contactStarted, contactEnded, contactImpact } = buffers;
    if (
      triggerEntered.count + triggerExited.count + contactStarted.count + contactEnded.count +
          contactImpact.count === 0
    ) return;
    sortEventBuffer(triggerExited);
    sortEventBuffer(triggerEntered);
    sortEventBuffer(contactEnded);
    sortEventBuffer(contactStarted);
    sortEventBuffer(contactImpact, true);
    let dropped = 0;
    for (let i = 0; i < triggerExited.count; i++) {
      const trigger = triggerExited.first[i] as EntityId;
      const other = triggerExited.second[i] as EntityId;
      if (!this.#triggers.delete(pairKey(trigger, other))) continue;
      events.emit("triggerExited", {
        trigger,
        other,
        reason: EXIT_REASON_NAMES[triggerExited.reason[i]],
      });
    }
    for (let i = 0; i < triggerEntered.count; i++) {
      if (i >= cap) {
        dropped++;
        continue;
      }
      const trigger = triggerEntered.first[i] as EntityId;
      const other = triggerEntered.second[i] as EntityId;
      this.#triggers.add(pairKey(trigger, other));
      events.emit("triggerEntered", { trigger, other });
    }
    for (let i = 0; i < contactEnded.count; i++) {
      const a = contactEnded.first[i] as EntityId;
      const b = contactEnded.second[i] as EntityId;
      if (!this.#contacts.delete(pairKey(a, b))) continue;
      events.emit("contactEnded", { a, b, reason: EXIT_REASON_NAMES[contactEnded.reason[i]] });
    }
    for (let i = 0; i < contactStarted.count; i++) {
      if (i >= cap) {
        dropped++;
        continue;
      }
      const a = contactStarted.first[i] as EntityId;
      const b = contactStarted.second[i] as EntityId;
      this.#contacts.add(pairKey(a, b));
      events.emit("contactStarted", { a, b });
    }
    for (let i = 0; i < contactImpact.count; i++) {
      if (i >= cap) {
        dropped++;
        continue;
      }
      const d = contactImpact.direction;
      events.emit("contactImpact", {
        a: contactImpact.first[i] as EntityId,
        b: contactImpact.second[i] as EntityId,
        force: contactImpact.force[i],
        direction: { x: d[i * 3], y: d[i * 3 + 1], z: d[i * 3 + 2] },
      });
    }
    buffers.clear();
    if (dropped === 0) return;
    this.dropped += dropped;
    if (tick - this.#lastWarnTick >= ticksPerSecond) {
      this.#lastWarnTick = tick;
      log.warn(physicsErrors.contactEventsDropped({ dropped, cap }));
    }
  }
}
