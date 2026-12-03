/**
 * Chunk requests of one realtime connection (M13 §7.1, NET-23, ADR 0087): the client asks for the
 * Chunks its Streaming Rings need (`ChunkRequest`, ≤ 32 wants per message, at most once per Frame,
 * "now" first), releases the ones it left (`ChunkRelease`) and remembers each Chunk's known revision
 * and edit seq so a resume or rejoin asks only for what changed.
 *
 * M13 seed: the public types; stream C implements the bodies and adds `RealtimeClient.chunks`.
 *
 * @module
 */

import type { ChunkKey } from "@toyart/world";
import type { EditOpRef, OpenWorldInfo } from "../generated/protocol.g.ts";

/** Requests sent and not answered yet never exceed this (TUNED, below the server's 32). */
export const MAX_OUTSTANDING_CHUNK_REQUESTS = 24;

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

/** Chunk requests of one connection (client.chunks). */
export class RealtimeChunks {
  /** Queues wants; sent at most once per Frame, ≤ 32 per message, deduplicated, "now" first. */
  request(wants: readonly ChunkWantInput[]): void {
    void wants;
    throw new Error("M13: not implemented");
  }

  /** Releases Chunks (drops their subscriptions and queued wants on the server). */
  release(keys: readonly ChunkKey[]): void {
    void keys;
    throw new Error("M13: not implemented");
  }

  /** Requests sent and not answered yet; never above {@link MAX_OUTSTANDING_CHUNK_REQUESTS}. */
  get outstanding(): number {
    throw new Error("M13: not implemented");
  }

  /** Known revision and last edit seq of a Chunk (resync), or null. */
  known(key: ChunkKey): KnownChunk | null {
    void key;
    throw new Error("M13: not implemented");
  }

  /** The server's Open World limits from RoomJoined, or null outside an Open World Room. */
  get info(): OpenWorldInfoData | null {
    throw new Error("M13: not implemented");
  }

  /** Debug and e2e: ignore replies for a Chunk while on (simulates a stall, WLD-17). */
  withhold(key: ChunkKey, on: boolean): void {
    void key;
    void on;
    throw new Error("M13: not implemented");
  }
}
