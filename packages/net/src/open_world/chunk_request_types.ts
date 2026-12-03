/**
 * Limits and value types of the Open World Chunk requests (M13 §7.1, NET-23); `realtime_chunks.ts`
 * re-exports them.
 *
 * @module
 */

import type { ChunkKey } from "@toyart/world";
import type { EditOpRef, OpenWorldInfo } from "../generated/protocol.g.ts";

/**
 * Requests sent and not answered yet never exceed this (TUNED, below the server's default 32); a
 * smaller `OpenWorldInfo.maxQueuedRequests` lowers it.
 */
export const MAX_OUTSTANDING_CHUNK_REQUESTS = 24;
/** Wants per `ChunkRequest` (protocol limit). */
export const MAX_WANTS_PER_CHUNK_REQUEST = 32;
/** Chunk Keys per `ChunkRelease` (protocol limit). */
export const MAX_CHUNKS_PER_CHUNK_RELEASE = 512;
/** Released Chunks whose data stays cached (TUNED). */
export const RELEASED_CHUNK_CACHE_SIZE = 64;
/** Queued requests are flushed after this long when nobody calls `flush()`, ms. */
export const CHUNK_FLUSH_FALLBACK_MS = 50;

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
