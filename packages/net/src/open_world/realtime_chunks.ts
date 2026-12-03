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
 *   only what changed).
 * - Flow control: at most {@link MAX_OUTSTANDING_CHUNK_REQUESTS} wants wait for an answer: a `full`
 *   want is answered by its first `ChunkEdits`, a `low` want by `ChunkSummary`, either by
 *   `ChunkRefused`.
 * - A refusal logs TAE8121 (rate-limited per reason) and marks the Chunk refused: its wants are
 *   dropped until `clearRefused()` (the engine calls it when the ring centre moves).
 * - Released Chunks keep their Critical Data, Edit Layer and summary in an LRU of
 *   {@link RELEASED_CHUNK_CACHE_SIZE}, so a return trip needs no new download.
 * - On resume and on rejoining the same Game World every wanted Chunk is requested again; joining
 *   another Room, leaving or closing forgets everything.
 *
 * @module
 */

import { getLogger } from "@toyart/core";
import { type ChunkKey, chunkKeyId, chunkKeyToString } from "@toyart/world";
import type { CriticalChunkStore } from "../critical/critical_store.ts";
import type {
  ChunkRefused,
  ChunkSummary,
  ChunkWant,
  EditOpRef,
  OpenWorldInfo,
  ToClientMessage,
  ToServerMessage,
} from "../generated/protocol.g.ts";
import { realtimeErrors } from "../realtime/realtime_errors.ts";
import type { JoinedRoom, RealtimeStatus, RealtimeTimers } from "../realtime/realtime_types.ts";
import { ChunkSummaryStore } from "./chunk_summary_store.ts";
import { EditLayerStore } from "./edit_layer_store.ts";
import { decodeChunkSummary, loadSummaryDecoder, summaryDecoderLoaded } from "./summary_decode.ts";

/** Requests sent and not answered yet never exceed this (TUNED, below the server's 32). */
export const MAX_OUTSTANDING_CHUNK_REQUESTS = 24;
/** Wants per `ChunkRequest` (protocol limit). */
export const MAX_WANTS_PER_CHUNK_REQUEST = 32;
/** Chunk Keys per `ChunkRelease` (protocol limit). */
export const MAX_CHUNKS_PER_CHUNK_RELEASE = 512;
/** Released Chunks whose data stays cached (TUNED). */
export const RELEASED_CHUNK_CACHE_SIZE = 64;
/** Queued requests are flushed after this long when nobody calls `flush()`, ms. */
export const CHUNK_FLUSH_FALLBACK_MS = 50;
/** TAE8121 logs once per refusal reason within this window, ms. */
export const CHUNK_REFUSAL_LOG_INTERVAL_MS = 10_000;

/** The Open World limits the server enforces, from `RoomJoined.openWorld`. */
export type OpenWorldInfoData = Readonly<OpenWorldInfo>;

/** One written Edit Layer op (`EditOpRef`): Chunk Key and sequence number. */
export type EditOpRefData = Readonly<EditOpRef>;

/** One Chunk the client wants. */
export interface ChunkWantInput {
  readonly key: ChunkKey;
  /** "full": Critical Data and the Edit Layer (simulate and render rings); "low": a Chunk Summary. */
  readonly detail: "full" | "low";
  /** "now": the simulate ring or a stalled Chunk; "ahead": everything else. */
  readonly priority: "now" | "ahead";
}

/** A Chunk's known Critical Data revision and last applied edit seq. */
export interface KnownChunk {
  readonly revision: number;
  readonly editSeq: number;
}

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

interface Want {
  readonly key: ChunkKey;
  detail: "full" | "low";
  priority: "now" | "ahead";
}

/** Chunk requests of one connection (client.chunks). */
export class RealtimeChunks {
  readonly #log = getLogger("net");
  readonly #context: RealtimeChunksContext;
  readonly #wanted = new Map<number, Want>();
  readonly #queued = new Map<number, Want>();
  readonly #outstanding = new Map<number, "full" | "low">();
  readonly #releases = new Map<number, ChunkKey>();
  readonly #refused = new Set<number>();
  readonly #withheld = new Set<number>();
  /** Released Chunks with cached data, oldest first. */
  readonly #released = new Map<number, ChunkKey>();
  readonly #refusalLoggedAt = new Map<string, number>();
  #info: OpenWorldInfoData | null = null;
  #worldId = "";
  #timer: number | null = null;
  /** Low-detail terrains (`chunkSummaries` reads it). */
  readonly summaries = new ChunkSummaryStore();
  /** Applied Edit Layers (`editLayers` reads it; written in `net.receive`). */
  readonly editLayers = new EditLayerStore();

  constructor(context: RealtimeChunksContext) {
    this.#context = context;
  }

  /** Queues wants; sent at most once per Frame, ≤ 32 per message, deduplicated, "now" first. */
  request(wants: readonly ChunkWantInput[]): void {
    for (const input of wants) {
      const id = chunkKeyId(input.key);
      if (this.#refused.has(id)) continue;
      this.#released.delete(id);
      this.#releases.delete(id);
      const key = Object.freeze({ x: input.key.x, z: input.key.z });
      this.#wanted.set(id, { key, detail: input.detail, priority: input.priority });
      this.#queue(id, key, input.detail, input.priority);
    }
    this.#schedule();
  }

  /** Releases Chunks (drops their subscriptions and queued wants on the server). */
  release(keys: readonly ChunkKey[]): void {
    for (const input of keys) {
      const id = chunkKeyId(input);
      const key = Object.freeze({ x: input.x, z: input.z });
      this.#wanted.delete(id);
      this.#queued.delete(id);
      this.#outstanding.delete(id);
      this.#releases.set(id, key);
      this.#released.delete(id);
      this.#released.set(id, key);
    }
    this.#trimReleased();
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
    const capacity = Math.min(
      MAX_WANTS_PER_CHUNK_REQUEST,
      MAX_OUTSTANDING_CHUNK_REQUESTS - this.#outstanding.size,
    );
    // Without capacity the next answer schedules the flush.
    if (capacity <= 0 || this.#queued.size === 0) return;
    const picked: [number, Want][] = [];
    for (const priority of ["now", "ahead"] as const) {
      for (const entry of this.#queued) {
        if (picked.length >= capacity) break;
        if (entry[1].priority === priority) picked.push(entry);
      }
    }
    const wants: ChunkWant[] = [];
    for (const [id, want] of picked) {
      this.#queued.delete(id);
      this.#outstanding.set(id, want.detail);
      const known = want.detail === "full" ? this.known(want.key) : null;
      wants.push({
        chunkX: want.key.x,
        chunkZ: want.key.z,
        detail: want.detail,
        priority: want.priority,
        knownRevision: known?.revision ?? 0,
        knownEditSeq: known?.editSeq ?? 0,
      });
    }
    this.#context.send({ type: "ChunkRequest", data: { wants } });
  }

  /** Requests sent and not answered yet; never above {@link MAX_OUTSTANDING_CHUNK_REQUESTS}. */
  get outstanding(): number {
    return this.#outstanding.size;
  }

  /** Wants waiting to be sent. */
  get queued(): number {
    return this.#queued.size;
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

  /** True when the server refused the Chunk since the last `clearRefused()`. */
  isRefused(key: ChunkKey): boolean {
    return this.#refused.has(chunkKeyId(key));
  }

  /** Forgets refusals (the ring centre moved); refused Chunks may be requested again. */
  clearRefused(): void {
    this.#refused.clear();
  }

  /** Debug and e2e: ignore replies for a Chunk while on (simulates a stall, WLD-17). */
  withhold(key: ChunkKey, on: boolean): void {
    const id = chunkKeyId(key);
    if (on) {
      this.#withheld.add(id);
      return;
    }
    if (!this.#withheld.delete(id)) return;
    const want = this.#wanted.get(id);
    if (want === undefined) return;
    this.#outstanding.delete(id);
    this.#queue(id, want.key, want.detail, "now");
    this.#schedule();
  }

  /** Internal (`edit_ops_apply.ts`): a sequence gap; asks for the Chunk again, "full" and "now". */
  resync(key: ChunkKey): void {
    const id = chunkKeyId(key);
    if (this.#outstanding.get(id) === "full") return; // the answer on its way resyncs it
    this.#queue(id, Object.freeze({ x: key.x, z: key.z }), "full", "now");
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
          this.#queued.clear();
          this.#outstanding.clear();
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
        return this.#answered(message.data.chunkX, message.data.chunkZ, "full");
      case "CriticalData":
        return this.#info !== null &&
          this.#withheld.has(chunkKeyId({ x: message.data.chunkX, z: message.data.chunkZ }));
    }
    return false;
  }

  /** Queues a want (merging with a queued one; skipping an outstanding one of the same detail). */
  #queue(id: number, key: ChunkKey, detail: "full" | "low", priority: "now" | "ahead"): void {
    if (this.#outstanding.get(id) === detail) return;
    const queued = this.#queued.get(id);
    if (queued !== undefined && queued.detail === detail) {
      if (priority === "now") queued.priority = "now";
      return;
    }
    this.#queued.delete(id);
    this.#queued.set(id, { key, detail, priority });
  }

  /** An answer arrived; true when it is withheld (dropped). */
  #answered(x: number, z: number, detail: "full" | "low"): boolean {
    const id = chunkKeyId({ x, z });
    if (this.#outstanding.get(id) === detail) {
      this.#outstanding.delete(id);
      if (this.#queued.size > 0) this.#schedule();
    }
    return this.#withheld.has(id);
  }

  #onRefused(refused: ChunkRefused): boolean {
    if (this.#answered(refused.chunkX, refused.chunkZ, refused.detail)) return true;
    const id = chunkKeyId({ x: refused.chunkX, z: refused.chunkZ });
    this.#refused.add(id);
    this.#queued.delete(id);
    const now = this.#context.now();
    const last = this.#refusalLoggedAt.get(refused.reason);
    if (last === undefined || now - last >= CHUNK_REFUSAL_LOG_INTERVAL_MS) {
      this.#refusalLoggedAt.set(refused.reason, now);
      this.#log.warn(realtimeErrors.chunkRequestRefused({
        chunk: chunkKeyToString({ x: refused.chunkX, z: refused.chunkZ }),
        detail: refused.detail,
        reason: refused.reason,
        code: refused.code,
      }));
    }
    return false;
  }

  #onSummary(summary: ChunkSummary): boolean {
    if (this.#answered(summary.chunkX, summary.chunkZ, "low")) return true;
    const room = this.#context.room();
    if (room === null || room.info.level !== summary.level || room.worldId !== summary.worldId) {
      return false;
    }
    if (summaryDecoderLoaded()) this.#storeSummary(summary);
    else void loadSummaryDecoder().then(() => this.#storeSummary(summary));
    return false;
  }

  #storeSummary(summary: ChunkSummary): void {
    const id = chunkKeyId({ x: summary.chunkX, z: summary.chunkZ });
    if (!this.#wanted.has(id) && !this.#released.has(id)) return; // released and evicted meanwhile
    try {
      this.summaries.set(decodeChunkSummary(summary));
    } catch (error) {
      this.#log.error(`ChunkSummary of ${summary.chunkX},${summary.chunkZ} was not applied`, error);
    }
  }

  /** Every wanted Chunk is requested again with its known values (resume, rejoin). */
  #resubscribe(): void {
    this.#outstanding.clear();
    this.#queued.clear();
    for (const [id, want] of this.#wanted) this.#queue(id, want.key, want.detail, want.priority);
    this.#schedule();
  }

  /** Drops the oldest released Chunks beyond the cache size, with their data. */
  #trimReleased(): void {
    while (this.#released.size > RELEASED_CHUNK_CACHE_SIZE) {
      const [id, key] = this.#released.entries().next().value!;
      this.#released.delete(id);
      this.#context.critical.delete(key.x, key.z);
      this.editLayers.delete(key);
      this.summaries.delete(key);
    }
  }

  #forget(): void {
    this.#info = null;
    this.#worldId = "";
    this.#wanted.clear();
    this.#queued.clear();
    this.#outstanding.clear();
    this.#releases.clear();
    this.#refused.clear();
    this.#released.clear();
    this.summaries.clear();
    this.editLayers.clear();
    if (this.#timer !== null) this.#context.timers.clearTimeout(this.#timer);
    this.#timer = null;
  }

  #schedule(): void {
    if (this.#timer !== null || (this.#queued.size === 0 && this.#releases.size === 0)) return;
    this.#timer = this.#context.timers.setTimeout(() => {
      this.#timer = null;
      this.flush();
    }, CHUNK_FLUSH_FALLBACK_MS);
  }
}
