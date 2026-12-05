/**
 * The voice pool allocator (AUD-03, M14 contract §6.2, ADR 0095): pure bookkeeping of which slot
 * plays which sound key at which priority since when. No Web Audio; allocation-free after
 * construction.
 *
 * @module
 */

import { SOUND_ID_SLOTS } from "../audio_constants.ts";

/** A request for a voice. */
export interface VoiceRequest {
  /** Resolved sound key: Asset ID or "sfx.<name>". */
  readonly key: string;
  /** 0..255; higher wins. */
  readonly priority: number;
  /** Per-sound voice limit. */
  readonly maxPerKey: number;
  /** Seconds. */
  readonly now: number;
}

/** The pool's answer. Grants are reused: read one before the next `request`. */
export type VoiceGrant =
  | { readonly kind: "free"; readonly slot: number }
  | { readonly kind: "steal"; readonly slot: number; readonly reason: "perKey" | "priority" }
  | { readonly kind: "refused" };

/** Slots the pool can address (the SoundId slot bits minus the facade-pending slot). */
const SLOT_LIMIT = SOUND_ID_SLOTS - 1;

/**
 * One pool of voices with per-sound limits and priority stealing. Rules, in order: (1) a key at
 * its limit steals its oldest voice; (2) else a free slot; (3) else the lowest-priority voice
 * (oldest among equals) if its priority is at most the request's; (4) else refused.
 */
export class VoicePool {
  #capacity: number;
  #active = 0;
  readonly #keys: (string | null)[] = new Array(SLOT_LIMIT).fill(null);
  readonly #priorities = new Float64Array(SLOT_LIMIT);
  readonly #startedAt = new Float64Array(SLOT_LIMIT);
  readonly #free: { kind: "free"; slot: number } = { kind: "free", slot: 0 };
  readonly #steal: { kind: "steal"; slot: number; reason: "perKey" | "priority" } = {
    kind: "steal",
    slot: 0,
    reason: "perKey",
  };
  readonly #refused: { readonly kind: "refused" } = { kind: "refused" };

  /** `capacity` voices at most (1..63). */
  constructor(capacity: number) {
    this.#capacity = clampCapacity(capacity);
  }

  /** Most voices at once. */
  get capacity(): number {
    return this.#capacity;
  }

  /** Occupied slots. */
  get active(): number {
    return this.#active;
  }

  /** The key a slot plays, or null when free. */
  keyOf(slot: number): string | null {
    return this.#keys[slot];
  }

  /** Decides where a new voice goes; the caller then `occupy`s (and stops a stolen voice). */
  request(request: VoiceRequest): VoiceGrant {
    // (1) Per-key limit: steal the oldest voice of the same key.
    let sameKey = 0;
    let oldestSameKey = -1;
    for (let slot = 0; slot < SLOT_LIMIT; slot++) {
      if (this.#keys[slot] !== request.key) continue;
      sameKey++;
      if (oldestSameKey < 0 || this.#startedAt[slot] < this.#startedAt[oldestSameKey]) {
        oldestSameKey = slot;
      }
    }
    if (oldestSameKey >= 0 && sameKey >= Math.max(1, request.maxPerKey)) {
      return this.#stealGrant(oldestSameKey, "perKey");
    }
    // (2) A free slot while under capacity.
    if (this.#active < this.#capacity) {
      for (let slot = 0; slot < SLOT_LIMIT; slot++) {
        if (this.#keys[slot] === null) {
          this.#free.slot = slot;
          return this.#free;
        }
      }
    }
    // (3) The lowest-priority voice, oldest among equals, if not above the request.
    const victim = this.#lowest();
    if (victim >= 0 && this.#priorities[victim] <= request.priority) {
      return this.#stealGrant(victim, "priority");
    }
    return this.#refused;
  }

  /** Marks `slot` as playing `key` from `startedAt` with `priority`. */
  occupy(slot: number, key: string, priority: number, startedAt: number): void {
    if (this.#keys[slot] === null) this.#active++;
    this.#keys[slot] = key;
    this.#priorities[slot] = priority;
    this.#startedAt[slot] = startedAt;
  }

  /** Frees `slot` (no-op when already free). */
  release(slot: number): void {
    if (this.#keys[slot] === null) return;
    this.#keys[slot] = null;
    this.#active--;
  }

  /**
   * Changes the capacity. When more voices play than fit, the lowest-priority ones (oldest among
   * equals) are released and returned, lowest first, for the caller to stop.
   */
  setCapacity(capacity: number): readonly number[] {
    this.#capacity = clampCapacity(capacity);
    const stopped: number[] = [];
    while (this.#active > this.#capacity) {
      const victim = this.#lowest();
      stopped.push(victim);
      this.release(victim);
    }
    return stopped;
  }

  #stealGrant(slot: number, reason: "perKey" | "priority"): VoiceGrant {
    this.#steal.slot = slot;
    this.#steal.reason = reason;
    return this.#steal;
  }

  /** The lowest-priority occupied slot, oldest among equals; -1 when empty. */
  #lowest(): number {
    let victim = -1;
    for (let slot = 0; slot < SLOT_LIMIT; slot++) {
      if (this.#keys[slot] === null) continue;
      if (
        victim < 0 || this.#priorities[slot] < this.#priorities[victim] ||
        (this.#priorities[slot] === this.#priorities[victim] &&
          this.#startedAt[slot] < this.#startedAt[victim])
      ) victim = slot;
    }
    return victim;
  }
}

/** Capacity limited to 1..63 (integers). */
function clampCapacity(capacity: number): number {
  if (!Number.isFinite(capacity)) return SLOT_LIMIT;
  return Math.min(SLOT_LIMIT, Math.max(1, Math.floor(capacity)));
}
