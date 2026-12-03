/**
 * Refused Chunk requests of one connection (M13 §7.1, §11.2, §18): the part of
 * {@link RealtimeChunks} that remembers what the server refused and when to ask again.
 *
 * - `outOfBounds` and `notOpenWorld` stick: the Chunk's wants are dropped until `clearSticky()`
 *   (the ring centre moved) or `lift()` (the hold re-requests a stalled Chunk).
 * - `unavailable` (a store load or generation failed), `queueFull` and `outOfRange` (the server
 *   checks the range against the Player position it has seen, which lags behind a teleport) are
 *   transient: the Chunk backs
 *   off for {@link CHUNK_RETRY_DELAY_MS}, doubled after every further transient refusal up to
 *   {@link CHUNK_RETRY_MAX_DELAY_MS}, and then `onRetry` asks for it again. An answer resets the
 *   delay.
 * - Every refusal logs TAE8121, at most once per reason within {@link CHUNK_REFUSAL_LOG_INTERVAL_MS}.
 *
 * Internal module.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import { chunkKeyToString } from "@toyart/world";
import type { ChunkRefusalReason, ChunkRefused } from "../generated/protocol.g.ts";
import { realtimeErrors } from "../realtime/realtime_errors.ts";
import type { RealtimeTimers } from "../realtime/realtime_types.ts";

/** TAE8121 logs once per refusal reason within this window, ms. */
export const CHUNK_REFUSAL_LOG_INTERVAL_MS = 10_000;
/** First wait before a transiently refused Chunk is asked for again, ms (TUNED). */
export const CHUNK_RETRY_DELAY_MS = 2_000;
/** The back-off never waits longer than this, ms (TUNED). */
export const CHUNK_RETRY_MAX_DELAY_MS = 30_000;

/**
 * Refusals the server may answer differently next time without the ring centre moving: `outOfRange`
 * too, because right after a teleport the request can reach the server before the new position.
 */
const TRANSIENT_REASONS: ReadonlySet<ChunkRefusalReason> = new Set([
  "unavailable",
  "queueFull",
  "outOfRange",
]);

/** What {@link ChunkRefusals} needs from its owner. */
export interface ChunkRefusalsContext {
  readonly timers: RealtimeTimers;
  now(): number;
  /** A transient refusal's back-off is over: ask for the Chunk again if it is still wanted. */
  onRetry(id: number): void;
}

/** Sticky refusals and back-offs by Chunk id (`chunkKeyId`). */
export class ChunkRefusals {
  readonly #log = getLogger("net");
  readonly #context: ChunkRefusalsContext;
  readonly #sticky = new Set<number>();
  /** When each backing-off Chunk may be asked for again (`now()` time). */
  readonly #backoffs = new Map<number, number>();
  /** The delay of a Chunk's last transient refusal, kept until it is answered. */
  readonly #delays = new Map<number, number>();
  readonly #loggedAt = new Map<string, number>();
  #timer: number | null = null;

  constructor(context: ChunkRefusalsContext) {
    this.#context = context;
  }

  /** True when a sticky refusal holds the Chunk's wants back. */
  isSticky(id: number): boolean {
    return this.#sticky.has(id);
  }

  /** True while a transiently refused Chunk waits for its retry. */
  isBackingOff(id: number): boolean {
    return this.#backoffs.has(id);
  }

  /** Records a refusal of Chunk `id` and logs TAE8121 (rate-limited per reason). */
  refused(id: number, refused: ChunkRefused): void {
    if (TRANSIENT_REASONS.has(refused.reason)) {
      const last = this.#delays.get(id);
      const delay = last === undefined
        ? CHUNK_RETRY_DELAY_MS
        : Math.min(last * 2, CHUNK_RETRY_MAX_DELAY_MS);
      this.#delays.set(id, delay);
      this.#backoffs.set(id, this.#context.now() + delay);
      this.#arm();
    } else {
      this.#sticky.add(id);
    }
    this.#logRefusal(refused);
  }

  /** The Chunk was answered: its next transient refusal waits the first delay again. */
  answered(id: number): void {
    this.#delays.delete(id);
  }

  /** Lifts any refusal of the Chunk (sticky or backing off); its delay stays for the next one. */
  lift(id: number): void {
    this.#sticky.delete(id);
    this.#backoffs.delete(id);
  }

  /** Forgets the sticky refusals (the ring centre moved). Back-offs keep running. */
  clearSticky(): void {
    this.#sticky.clear();
  }

  /** Drops every back-off without retrying (the owner requests every wanted Chunk anyway). */
  clearBackoffs(): void {
    this.#backoffs.clear();
    this.#disarm();
  }

  /** Forgets everything (Room change, close). */
  clear(): void {
    this.#sticky.clear();
    this.#delays.clear();
    this.clearBackoffs();
  }

  /** Runs the due retries and re-arms the timer for the next one. */
  #fire(): void {
    this.#timer = null;
    const now = this.#context.now();
    const due: number[] = [];
    for (const [id, at] of this.#backoffs) if (at <= now) due.push(id);
    for (const id of due) this.#backoffs.delete(id);
    for (const id of due) this.#context.onRetry(id);
    this.#arm();
  }

  /** Sets the timer for the earliest back-off (replacing an earlier timer). */
  #arm(): void {
    this.#disarm();
    if (this.#backoffs.size === 0) return;
    let next = Infinity;
    for (const at of this.#backoffs.values()) next = Math.min(next, at);
    const wait = Math.max(0, next - this.#context.now());
    this.#timer = this.#context.timers.setTimeout(() => this.#fire(), wait);
  }

  #disarm(): void {
    if (this.#timer !== null) this.#context.timers.clearTimeout(this.#timer);
    this.#timer = null;
  }

  #logRefusal(refused: ChunkRefused): void {
    const now = this.#context.now();
    const last = this.#loggedAt.get(refused.reason);
    if (last !== undefined && now - last < CHUNK_REFUSAL_LOG_INTERVAL_MS) return;
    this.#loggedAt.set(refused.reason, now);
    this.#log.warn(realtimeErrors.chunkRequestRefused({
      chunk: chunkKeyToString({ x: refused.chunkX, z: refused.chunkZ }),
      detail: refused.detail,
      reason: refused.reason,
      code: refused.code,
    }));
  }
}
