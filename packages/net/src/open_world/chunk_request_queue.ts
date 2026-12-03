/**
 * The request bookkeeping of {@link RealtimeChunks} (M13 §7.1): which Chunks the client wants,
 * which wants wait to be sent and which wait for an answer. Internal module of
 * `realtime_chunks.ts`.
 *
 * - `queue` merges a want into a queued one of the same detail ("now" wins), replaces one of the
 *   other detail, and skips a Chunk already outstanding with the same detail.
 * - `take` moves queued wants to outstanding, "now" before "ahead", in queue order.
 *
 * @module
 */

import type { ChunkKey } from "@toyart/world";
import type { ChunkWant } from "../generated/protocol.g.ts";
import type { KnownChunk } from "./chunk_request_types.ts";

/** A want (its priority may still rise to "now" while queued). */
export interface QueuedWant {
  readonly key: ChunkKey;
  detail: "full" | "low";
  priority: "now" | "ahead";
}

/** Wanted, queued and outstanding Chunks by Chunk id (`chunkKeyId`). */
export class ChunkRequestQueue {
  /** Every Chunk the engine wants (until released), with its latest detail and priority. */
  readonly wanted = new Map<number, QueuedWant>();
  /** Wants waiting to be sent, in queue order. */
  readonly queued = new Map<number, QueuedWant>();
  /** Sent wants waiting for their answer, by detail. */
  readonly outstanding = new Map<number, "full" | "low">();

  /** Queues a want (see the module doc). */
  queue(id: number, key: ChunkKey, detail: "full" | "low", priority: "now" | "ahead"): void {
    if (this.outstanding.get(id) === detail) return;
    const queued = this.queued.get(id);
    if (queued !== undefined && queued.detail === detail) {
      if (priority === "now") queued.priority = "now";
      return;
    }
    this.queued.delete(id);
    this.queued.set(id, { key, detail, priority });
  }

  /** Queues the Chunk's wanted detail again (`priority` overrides it); false when not wanted. */
  requeue(id: number, priority?: "now" | "ahead"): boolean {
    const want = this.wanted.get(id);
    if (want === undefined) return false;
    this.queue(id, want.key, want.detail, priority ?? want.priority);
    return true;
  }

  /** An answer of `detail` arrived; true when it ended an outstanding want. */
  answer(id: number, detail: "full" | "low"): boolean {
    if (this.outstanding.get(id) !== detail) return false;
    this.outstanding.delete(id);
    return true;
  }

  /** Forgets what was queued and outstanding and queues every wanted Chunk again (resume, rejoin). */
  requeueAll(): void {
    this.outstanding.clear();
    this.queued.clear();
    for (const [id, want] of this.wanted) this.queue(id, want.key, want.detail, want.priority);
  }

  /** The Chunk is released: it is no longer wanted, queued or outstanding. */
  drop(id: number): void {
    this.wanted.delete(id);
    this.queued.delete(id);
    this.outstanding.delete(id);
  }

  /** Forgets everything. */
  clear(): void {
    this.wanted.clear();
    this.queued.clear();
    this.outstanding.clear();
  }

  /**
   * Moves up to `capacity` queued wants to outstanding and returns them as wire wants, each `full`
   * want with the Chunk's known revision and edit seq (`known`, null when none).
   */
  take(capacity: number, known: (key: ChunkKey) => KnownChunk | null): ChunkWant[] {
    const picked: [number, QueuedWant][] = [];
    for (const priority of ["now", "ahead"] as const) {
      for (const entry of this.queued) {
        if (picked.length >= capacity) break;
        if (entry[1].priority === priority) picked.push(entry);
      }
    }
    const wants: ChunkWant[] = [];
    for (const [id, want] of picked) {
      this.queued.delete(id);
      this.outstanding.set(id, want.detail);
      const values = want.detail === "full" ? known(want.key) : null;
      wants.push({
        chunkX: want.key.x,
        chunkZ: want.key.z,
        detail: want.detail,
        priority: want.priority,
        knownRevision: values?.revision ?? 0,
        knownEditSeq: values?.editSeq ?? 0,
      });
    }
    return wants;
  }
}
