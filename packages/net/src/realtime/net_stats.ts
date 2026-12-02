/**
 * Traffic counters of a realtime client (M09 contract §7.1, §7.2): bytes and messages per message
 * type and direction, counted before the network simulator, as rates over the last
 * `STATS_WINDOW_MS` (TUNED 2 s), plus the share of messages the simulator marked lost over the last
 * `LOSS_WINDOW_MS` (10 s).
 *
 * Rates come from fixed rings of time buckets, so recording a message allocates nothing.
 *
 * Internal module.
 *
 * @module
 */

import { MessageId, type ProtocolMessageType } from "../generated/protocol.g.ts";
import type { NetStats, NetTypeStats } from "./realtime_types.ts";

/** Window of the byte and message rates (TUNED). */
export const STATS_WINDOW_MS = 2000;
/** Window of the simulated loss percentage. */
export const LOSS_WINDOW_MS = 10_000;

const RATE_BUCKET_MS = 100;
const RATE_BUCKETS = STATS_WINDOW_MS / RATE_BUCKET_MS;
const LOSS_BUCKET_MS = 1000;
const LOSS_BUCKETS = LOSS_WINDOW_MS / LOSS_BUCKET_MS;

/** A ring of time buckets that sums two counters over its window. */
class BucketRing {
  readonly #bucketMs: number;
  readonly #indices: Float64Array;
  readonly #first: Float64Array;
  readonly #second: Float64Array;

  constructor(bucketMs: number, buckets: number) {
    this.#bucketMs = bucketMs;
    this.#indices = new Float64Array(buckets).fill(-1);
    this.#first = new Float64Array(buckets);
    this.#second = new Float64Array(buckets);
  }

  add(now: number, first: number, second: number): void {
    const index = Math.floor(now / this.#bucketMs);
    const slot = index % this.#indices.length;
    if (this.#indices[slot] !== index) {
      this.#indices[slot] = index;
      this.#first[slot] = 0;
      this.#second[slot] = 0;
    }
    this.#first[slot] += first;
    this.#second[slot] += second;
  }

  /** Sums of the buckets inside the window ending at `now`, written to `out`. */
  sum(now: number, out: [number, number]): [number, number] {
    const current = Math.floor(now / this.#bucketMs);
    out[0] = 0;
    out[1] = 0;
    for (let slot = 0; slot < this.#indices.length; slot++) {
      const index = this.#indices[slot];
      if (index > current - this.#indices.length && index <= current) {
        out[0] += this.#first[slot];
        out[1] += this.#second[slot];
      }
    }
    return out;
  }
}

/** The counters of one message type in one direction. */
interface TypeCounter {
  readonly type: ProtocolMessageType;
  readonly direction: "in" | "out";
  readonly ring: BucketRing;
  totalBytes: number;
  lastBytes: number;
}

/** The NetStats of a realtime client, plus the recording methods the client calls. */
export class NetStatsRecorder implements NetStats {
  readonly #now: () => number;
  readonly #counters = new Map<string, TypeCounter>();
  readonly #inRing = new BucketRing(RATE_BUCKET_MS, RATE_BUCKETS);
  readonly #outRing = new BucketRing(RATE_BUCKET_MS, RATE_BUCKETS);
  readonly #lossRing = new BucketRing(LOSS_BUCKET_MS, LOSS_BUCKETS);
  readonly #scratch: [number, number] = [0, 0];

  constructor(now: () => number) {
    this.#now = now;
  }

  /** Records one message of `bytes` bytes. */
  record(direction: "in" | "out", type: ProtocolMessageType, bytes: number): void {
    const now = this.#now();
    const key = direction === "in" ? `<${type}` : `>${type}`;
    let counter = this.#counters.get(key);
    if (counter === undefined) {
      counter = {
        type,
        direction,
        ring: new BucketRing(RATE_BUCKET_MS, RATE_BUCKETS),
        totalBytes: 0,
        lastBytes: 0,
      };
      this.#counters.set(key, counter);
    }
    counter.totalBytes += bytes;
    counter.lastBytes = bytes;
    counter.ring.add(now, bytes, 1);
    (direction === "in" ? this.#inRing : this.#outRing).add(now, bytes, 1);
  }

  /** Records one message that passed the network simulator, `lost` when it was delayed as lost. */
  recordSimulated(lost: boolean): void {
    this.#lossRing.add(this.#now(), lost ? 1 : 0, 1);
  }

  /** Incoming bytes per second over the last 2 s. */
  get inBytesPerSecond(): number {
    return this.#inRing.sum(this.#now(), this.#scratch)[0] * 1000 / STATS_WINDOW_MS;
  }

  /** Outgoing bytes per second over the last 2 s. */
  get outBytesPerSecond(): number {
    return this.#outRing.sum(this.#now(), this.#scratch)[0] * 1000 / STATS_WINDOW_MS;
  }

  /** Percentage of simulated messages marked lost over the last 10 s (0 without simulation). */
  get lossPercent(): number {
    const [lost, total] = this.#lossRing.sum(this.#now(), this.#scratch);
    return total === 0 ? 0 : lost * 100 / total;
  }

  /** Incoming Snapshots per second over the last 2 s. */
  get snapshotsPerSecond(): number {
    const counter = this.#counters.get("<Snapshot");
    if (counter === undefined) return 0;
    return counter.ring.sum(this.#now(), this.#scratch)[1] * 1000 / STATS_WINDOW_MS;
  }

  /** Every type and direction seen so far: incoming first, then by message id. */
  byType(): readonly NetTypeStats[] {
    const now = this.#now();
    return [...this.#counters.values()]
      .sort((a, b) =>
        a.direction === b.direction
          ? MessageId[a.type] - MessageId[b.type]
          : a.direction === "in"
          ? -1
          : 1
      )
      .map((counter) => {
        const [bytes, messages] = counter.ring.sum(now, this.#scratch);
        return Object.freeze({
          type: counter.type,
          direction: counter.direction,
          messagesPerSecond: messages * 1000 / STATS_WINDOW_MS,
          bytesPerSecond: bytes * 1000 / STATS_WINDOW_MS,
          totalBytes: counter.totalBytes,
          lastBytes: counter.lastBytes,
        });
      });
  }
}
