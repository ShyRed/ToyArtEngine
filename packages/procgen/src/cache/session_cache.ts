/**
 * The Generation Cache of one Game session (M21 contract §11.3): the one cache the Texture Bakes
 * (render) and the Toy Figure glue (engine) share per World, with the two settings only the
 * engine knows:
 *
 * - `enabled`: `game.generation.cache = false` (and `?nocache=1`) bypass the cache for the rest
 *   of the session: `get` misses without a lookup and `put` stores nothing.
 * - `engineVersion`: `ENGINE_VERSION` of `@toyart/engine`, whose major.minor goes into every key
 *   (render and procgen cannot import the engine, so the engine sets it here).
 *
 * The underlying IndexedDB cache opens on the first lookup with the engine version set by then,
 * or earlier through {@link SessionGenerationCache.prepare}.
 * `stats.hits` and `misses` count the lookups that reached it (the load report's cache use);
 * `bytes` and `failures` are the underlying cache's.
 *
 * @module
 */

import { createCountedQueue, type WorkQueue, type World } from "@toyart/core";
import type {
  GenerationCache,
  GenerationCacheNamespace,
  GenerationCacheOptions,
  GenerationCacheStats,
} from "./generation_cache.ts";

/** The shared Generation Cache of a session with its settings. */
export interface SessionGenerationCache extends GenerationCache {
  /** False bypasses the cache: every `get` misses without a lookup, `put` stores nothing. */
  enabled: boolean;
  /** The engine version for the keys (major.minor); read when the cache opens. Default "0.0". */
  engineVersion: string;
  /**
   * Opens the underlying cache now when enabled (set `engineVersion` first), so the first lookup
   * of a Level load does not wait for the lazy chunks and the database to open. Never throws.
   */
  prepare(): void;
  /**
   * Since M24 (§3.4): the `generation-cache-writes` Work Queue: every `put` not settled yet (the
   * pool's, the Texture Bakes', the Impostors' and the Toy Figures' alike). The procgen Plugin
   * registers it.
   */
  readonly writes: WorkQueue;
}

/** Opens the underlying cache (tests pass an in-memory one). */
export type GenerationCacheOpener = (options: GenerationCacheOptions) => Promise<GenerationCache>;

/** `openGenerationCache`, loaded with the first lookup (the cache code stays out of the eager bundle). */
const openLazily: GenerationCacheOpener = (options) =>
  import("./generation_cache.ts").then((code) => code.openGenerationCache(options));

/** A session cache over `open` (default: `openGenerationCache`, loaded on first use). */
export function createSessionGenerationCache(
  open: GenerationCacheOpener = openLazily,
): SessionGenerationCache {
  let opened: Promise<GenerationCache | null> | null = null;
  let underlying: GenerationCache | null = null;
  const counts = { hits: 0, misses: 0 };
  const writes = createCountedQueue("generation-cache-writes");
  /** The open cache, or null when opening failed (the next call tries again; I4). */
  const cache = (): Promise<GenerationCache | null> => {
    opened ??= open({ engineVersion: session.engineVersion }).then((ready) => {
      underlying = ready;
      return ready;
    }, () => {
      opened = null; // e.g. the lazy chunk failed to load: miss now, retry on a later call
      return null;
    });
    return opened;
  };
  const stats: GenerationCacheStats = {
    get hits() {
      return counts.hits;
    },
    get misses() {
      return counts.misses;
    },
    get bytes() {
      return underlying?.stats.bytes ?? 0;
    },
    get failures() {
      return underlying?.stats.failures ?? 0;
    },
  };
  const session: SessionGenerationCache = {
    enabled: true,
    engineVersion: "0.0",
    stats,
    prepare() {
      if (session.enabled) void cache();
    },
    async get(namespace: GenerationCacheNamespace, key: string): Promise<Uint8Array | null> {
      if (!session.enabled) return null;
      const ready = await cache();
      if (ready === null) return null;
      const bytes = await ready.get(namespace, key);
      if (bytes === null) counts.misses++;
      else counts.hits++;
      return bytes;
    },
    async put(namespace: GenerationCacheNamespace, key: string, bytes: Uint8Array): Promise<void> {
      if (!session.enabled) return;
      writes.started();
      try {
        await (await cache())?.put(namespace, key, bytes);
      } finally {
        writes.finished();
      }
    },
    writes,
  };
  return session;
}

const sessions = new WeakMap<World, SessionGenerationCache>();

/** The World's session cache (created on first use). */
export function sessionGenerationCacheOf(world: World): SessionGenerationCache {
  let session = sessions.get(world);
  if (session === undefined) {
    session = createSessionGenerationCache();
    sessions.set(world, session);
  }
  return session;
}
