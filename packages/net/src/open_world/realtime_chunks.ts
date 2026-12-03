/**
 * Chunk requests of one realtime connection (M13 §7.1, NET-23, ADR 0087): the client asks for the
 * Chunks its Streaming Rings need (`ChunkRequest`, ≤ 32 wants per message, at most once per Frame,
 * "now" first), releases the ones it left (`ChunkRelease`) and remembers each Chunk's known revision
 * and edit seq so a resume or rejoin asks only for what changed.
 *
 * - `request` and `release` only queue; `flush()` sends (the engine calls it once per Frame; a
 *   fallback timer of {@link CHUNK_FLUSH_FALLBACK_MS} flushes for clients without Frames). A want
 *   for a Chunk already queued with the same detail merges ("now" wins); one already outstanding
 *   with the same detail is skipped; a want for an answered Chunk is sent again (the server answers
 *   only what changed). The bookkeeping lives in `chunk_request_queue.ts`.
 * - Flow control: at most {@link MAX_OUTSTANDING_CHUNK_REQUESTS} wants, and never more than the
 *   server's `OpenWorldInfo.maxQueuedRequests`, wait for an answer: a `full` want is answered by its
 *   first `ChunkEdits`, a `low` want by `ChunkSummary`, either by `ChunkRefused`.
 * - A refusal logs TAE8121 (rate-limited per reason; `chunk_refusals.ts`). `outOfBounds` and
 *   `notOpenWorld` mark the Chunk refused: its wants are dropped until `clearRefused()` (the engine
 *   calls it when the ring centre moves) or `retry()`. `unavailable`, `queueFull` and `outOfRange`
 *   (the server's view of the Player lags behind a teleport) are transient: the Chunk is asked for
 *   again after a back-off.
 * - Released Chunks keep their Critical Data, Edit Layer and summary in an LRU of
 *   `RELEASED_CHUNK_CACHE_SIZE` (`released_chunks.ts`), so a return trip needs no new download.
 * - On resume and on rejoining the same Game World every wanted Chunk is requested again; joining
 *   another Room, leaving or closing forgets everything.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import { type ChunkKey, chunkKeyId } from "@toyart/world";
import type { CriticalChunkStore } from "../critical/critical_store.ts";
import type {
  ChunkRefused,
  ChunkSummary,
  ToClientMessage,
  ToServerMessage,
} from "../generated/protocol.g.ts";
import type { JoinedRoom, RealtimeStatus, RealtimeTimers } from "../realtime/realtime_types.ts";
import { ChunkRefusals } from "./chunk_refusals.ts";
import { ChunkRequestQueue } from "./chunk_request_queue.ts";
import {
  CHUNK_FLUSH_FALLBACK_MS,
  type ChunkWantInput,
  type KnownChunk,
  MAX_CHUNKS_PER_CHUNK_RELEASE,
  MAX_OUTSTANDING_CHUNK_REQUESTS,
  MAX_WANTS_PER_CHUNK_REQUEST,
  type OpenWorldInfoData,
} from "./chunk_request_types.ts";
import { ChunkSummaryStore } from "./chunk_summary_store.ts";
import { EditLayerStore } from "./edit_layer_store.ts";
import { ReleasedChunks } from "./released_chunks.ts";
import { receiveChunkSummary } from "./summary_decode.ts";

export * from "./chunk_request_types.ts";
export {
  CHUNK_REFUSAL_LOG_INTERVAL_MS,
  CHUNK_RETRY_DELAY_MS,
  CHUNK_RETRY_MAX_DELAY_MS,
} from "./chunk_refusals.ts";

/** What `RealtimeChunks` needs from its client. */
export interface RealtimeChunksContext {
  readonly timers: RealtimeTimers;
  now(): number;
  status(): RealtimeStatus;
  room(): JoinedRoom | null;
  /** The client's Critical Data store (known revisions; released Chunks leave it with the LRU). */
  readonly critical: CriticalChunkStore;
  /** Sends a message (the client checks the connection). */
  send(message: ToServerMessage): void;
}

/** Chunk requests of one connection (client.chunks). */
export class RealtimeChunks {
  readonly #log = getLogger("net");
  readonly #context: RealtimeChunksContext;
  readonly #requests = new ChunkRequestQueue();
  readonly #releases = new Map<number, ChunkKey>();
  readonly #refusals: ChunkRefusals;
  readonly #withheld = new Set<number>();
  readonly #released: ReleasedChunks;
  #info: OpenWorldInfoData | null = null;
  #worldId = "";
  #timer: number | null = null;
  /** Low-detail terrains (`chunkSummaries` reads it). */
  readonly summaries = new ChunkSummaryStore();
  /** Applied Edit Layers (`editLayers` reads it; written in `net.receive`). */
  readonly editLayers = new EditLayerStore();

  constructor(context: RealtimeChunksContext) {
    this.#context = context;
    this.#refusals = new ChunkRefusals({
      timers: context.timers,
      now: () => context.now(),
      onRetry: (id) => {
        if (this.#requests.requeue(id)) this.#schedule();
      },
    });
    this.#released = new ReleasedChunks((key) => {
      context.critical.delete(key.x, key.z);
      this.editLayers.delete(key);
      this.summaries.delete(key);
    });
  }

  /**
   * Queues wants; sent at most once per Frame, ≤ 32 per message, deduplicated, "now" first. A
   * refused Chunk is skipped; one backing off after a transient refusal is sent when that ends.
   */
  request(wants: readonly ChunkWantInput[]): void {
    for (const input of wants) {
      const id = chunkKeyId(input.key);
      if (this.#refusals.isSticky(id)) continue;
      this.#released.delete(id);
      this.#releases.delete(id);
      const key = Object.freeze({ x: input.key.x, z: input.key.z });
      this.#requests.wanted.set(id, { key, detail: input.detail, priority: input.priority });
      if (!this.#refusals.isBackingOff(id)) {
        this.#requests.queue(id, key, input.detail, input.priority);
      }
    }
    this.#schedule();
  }

  /**
   * Lifts any refusal of these Chunks and requests them (M13 §8.5: the hold re-requests a stalled
   * Chunk "now" even when the server refused it before).
   */
  retry(wants: readonly ChunkWantInput[]): void {
    for (const input of wants) this.#refusals.lift(chunkKeyId(input.key));
    this.request(wants);
  }

  /** Releases Chunks (drops their subscriptions and queued wants on the server). */
  release(keys: readonly ChunkKey[]): void {
    for (const input of keys) {
      const id = chunkKeyId(input);
      const key = Object.freeze({ x: input.x, z: input.z });
      this.#requests.drop(id);
      this.#releases.set(id, key);
      this.#released.add(id, key);
    }
    this.#released.trim();
    this.#schedule();
  }

  /** Sends the queued releases and as many queued wants as flow control allows (one message each). */
  flush(): void {
    if (this.#timer !== null) this.#context.timers.clearTimeout(this.#timer);
    this.#timer = null;
    const room = this.#context.room();
    if (this.#context.status() !== "connected" || room === null || this.#info === null) return;
    if (this.#releases.size > 0) {
      const chunks = [...this.#releases.values()].slice(0, MAX_CHUNKS_PER_CHUNK_RELEASE);
      for (const key of chunks) this.#releases.delete(chunkKeyId(key));
      this.#context.send({
        type: "ChunkRelease",
        data: { chunks: chunks.map((key) => ({ chunkX: key.x, chunkZ: key.z })) },
      });
    }
    const limit = Math.min(MAX_OUTSTANDING_CHUNK_REQUESTS, this.#info.maxQueuedRequests);
    const capacity = Math.min(MAX_WANTS_PER_CHUNK_REQUEST, limit - this.#requests.outstanding.size);
    // Without capacity the next answer schedules the flush.
    if (capacity <= 0 || this.#requests.queued.size === 0) return;
    const wants = this.#requests.take(capacity, (key) => this.known(key));
    this.#context.send({ type: "ChunkRequest", data: { wants } });
  }

  /**
   * Requests sent and not answered yet; never above {@link MAX_OUTSTANDING_CHUNK_REQUESTS} nor the
   * server's `maxQueuedRequests`.
   */
  get outstanding(): number {
    return this.#requests.outstanding.size;
  }

  /** Wants waiting to be sent. */
  get queued(): number {
    return this.#requests.queued.size;
  }

  /** Known revision and last edit seq of a Chunk (resync), or null. */
  known(key: ChunkKey): KnownChunk | null {
    const revision = this.#context.critical.appliedRevision(key.x, key.z);
    const editSeq = this.editLayers.get(key)?.lastSeq ?? 0;
    return revision === 0 && editSeq === 0 ? null : { revision, editSeq };
  }

  /** The server's Open World limits from RoomJoined, or null outside an Open World Room. */
  get info(): OpenWorldInfoData | null {
    return this.#info;
  }

  /**
   * True when the server refused the Chunk (outOfBounds, notOpenWorld) since the last
   * `clearRefused()` or `retry()`; a transiently refused Chunk is not refused, it backs off.
   */
  isRefused(key: ChunkKey): boolean {
    return this.#refusals.isSticky(chunkKeyId(key));
  }

  /** Forgets refusals (the ring centre moved); refused Chunks may be requested again. */
  clearRefused(): void {
    this.#refusals.clearSticky();
  }

  /** Debug and e2e: ignore replies for a Chunk while on (simulates a stall, WLD-17). */
  withhold(key: ChunkKey, on: boolean): void {
    const id = chunkKeyId(key);
    if (on) {
      this.#withheld.add(id);
      return;
    }
    if (!this.#withheld.delete(id) || !this.#requests.wanted.has(id)) return;
    this.#requests.outstanding.delete(id);
    this.#requests.requeue(id, "now");
    this.#schedule();
  }

  /** Internal (`edit_ops_apply.ts`): a sequence gap; asks for the Chunk again, "full" and "now". */
  resync(key: ChunkKey): void {
    const id = chunkKeyId(key);
    if (this.#requests.outstanding.get(id) === "full") return; // the answer on its way resyncs it
    this.#requests.queue(id, Object.freeze({ x: key.x, z: key.z }), "full", "now");
    this.#schedule();
  }

  /** Internal: the client closed or failed for good; forgets everything. */
  closed(): void {
    this.#forget();
  }

  /**
   * Internal: called by the client for every message after its own state changed and before the
   * other parts and the `on` handlers; returns true when the message must be dropped (withheld).
   */
  handle(message: ToClientMessage): boolean {
    switch (message.type) {
      case "Welcome":
        if (message.data.resumed && message.data.room !== null) this.#resubscribe();
        else {
          this.#info = null; // a rejoin of the same Game World resubscribes
          this.#requests.queued.clear();
          this.#requests.outstanding.clear();
        }
        return false;
      case "RoomJoined": {
        const info = message.data.openWorld;
        // A rejoin of the same Game World keeps the Edit Layers and released Chunks, even when
        // the engine released every Chunk while the connection was down, so wants resync.
        if (info !== null && message.data.worldId === this.#worldId) {
          this.#info = Object.freeze({ ...info });
          this.#resubscribe();
        } else {
          this.#forget();
          this.#info = info === null ? null : Object.freeze({ ...info });
          this.#worldId = message.data.worldId;
        }
        return false;
      }
      case "RoomLeft":
      case "LevelChange":
        this.#forget();
        return false;
      case "ChunkRefused":
        return this.#onRefused(message.data);
      case "ChunkSummary":
        return this.#onSummary(message.data);
      case "ChunkEdits":
        return this.#answered(message.data.chunkX, message.data.chunkZ, "full", true);
      case "CriticalData":
        return this.#info !== null &&
          this.#withheld.has(chunkKeyId({ x: message.data.chunkX, z: message.data.chunkZ }));
    }
    return false;
  }

  /** An answer arrived (`served`: not a refusal); true when it is withheld (dropped). */
  #answered(x: number, z: number, detail: "full" | "low", served: boolean): boolean {
    const id = chunkKeyId({ x, z });
    if (served) this.#refusals.answered(id);
    if (this.#requests.answer(id, detail) && this.#requests.queued.size > 0) this.#schedule();
    return this.#withheld.has(id);
  }

  #onRefused(refused: ChunkRefused): boolean {
    if (this.#answered(refused.chunkX, refused.chunkZ, refused.detail, false)) return true;
    const id = chunkKeyId({ x: refused.chunkX, z: refused.chunkZ });
    this.#requests.queued.delete(id);
    this.#refusals.refused(id, refused);
    return false;
  }

  #onSummary(summary: ChunkSummary): boolean {
    if (this.#answered(summary.chunkX, summary.chunkZ, "low", true)) return true;
    const room = this.#context.room();
    if (room === null || room.info.level !== summary.level || room.worldId !== summary.worldId) {
      return false;
    }
    const id = chunkKeyId({ x: summary.chunkX, z: summary.chunkZ });
    // A Chunk released and evicted while the decoder loaded keeps no summary.
    const kept = () => this.#requests.wanted.has(id) || this.#released.has(id);
    receiveChunkSummary(summary, this.summaries, kept, this.#log);
    return false;
  }

  /** Every wanted Chunk is requested again with its known values (resume, rejoin). */
  #resubscribe(): void {
    this.#refusals.clearBackoffs();
    this.#requests.requeueAll();
    this.#schedule();
  }

  #forget(): void {
    this.#info = null;
    this.#worldId = "";
    this.#requests.clear();
    this.#releases.clear();
    this.#refusals.clear();
    this.#released.clear();
    this.summaries.clear();
    this.editLayers.clear();
    if (this.#timer !== null) this.#context.timers.clearTimeout(this.#timer);
    this.#timer = null;
  }

  #schedule(): void {
    const idle = this.#requests.queued.size === 0 && this.#releases.size === 0;
    if (this.#timer !== null || idle) return;
    this.#timer = this.#context.timers.setTimeout(() => {
      this.#timer = null;
      this.flush();
    }, CHUNK_FLUSH_FALLBACK_MS);
  }
}
