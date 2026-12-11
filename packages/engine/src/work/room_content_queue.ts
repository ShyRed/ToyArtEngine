/**
 * The `room-content` Work Queue (M23 contract §3.3): `__toyart.settle()` waits for the content of
 * the Room the Game joins, not only for the Level it loaded. `pending()` is 1 from the moment the
 * Game starts joining a Room (the auto-join from `begin()`, a quick join, a join by code or id, a
 * rejoin, a server-driven Level change) until the first Snapshot of that join is applied and, in an
 * Open World Room, every Chunk of the simulate ring has its Critical Data; else 0. A failed or
 * cancelled join completes it too, so a settle never hangs on an offline Game. `completed()`
 * counts finished joins (failed ones included).
 *
 * The realtime glue (`net/realtime_glue.ts`) registers it and reports the join events; a Game
 * without realtime (no Game server, Vite only, or `multiplayer.mode` "off") never registers it, so
 * it is never pending there.
 *
 * The content checks are read lazily: `pending()` completes the join the first time it finds the
 * content present. `whenIdle()` therefore also polls `pending()` every
 * {@link ROOM_CONTENT_POLL_MS} while someone waits (the settle loop reads `pending()` every worked
 * Frame anyway); the poll stops with the last waiter and on {@link RoomContentQueue.dispose}.
 *
 * Internal module.
 *
 * @module
 */

import type { WorkQueue, World } from "@toyart/core";
import { replicationOf } from "@toyart/net";
import { openWorldRuntimeOf } from "../open_world/open_world_runtime.ts";
import { openWorldSourcesOf } from "../open_world/open_world_sources.ts";

/** The queue's name (M23 §3.3). */
export const ROOM_CONTENT_QUEUE = "room-content";

/** How often a pending `whenIdle()` reads the content again, ms (TUNED). */
export const ROOM_CONTENT_POLL_MS = 50;

/** What the queue reads about the World. Tests pass their own. */
export interface RoomContentSources {
  /**
   * Room entries processed so far (a `RoomJoined`, `RoomLeft` or `LevelStart`, in arrival order
   * with the Snapshots); never decreases.
   */
  roomEntries(): number;
  /** Snapshots applied since the last Room entry: the entered Room's or Level's own. */
  snapshotsSinceRoomEntry(): number;
  /**
   * True when nothing beyond the first Snapshot is missing: outside an Open World Room always; in
   * one once every Chunk the simulate ring wants has its Critical Data.
   */
  openWorldReady(): boolean;
}

/** The {@link RoomContentSources} of a Game's World. */
export function worldRoomContentSources(world: World): RoomContentSources {
  return {
    roomEntries: () => replicationOf(world)?.roomEntries ?? 0,
    snapshotsSinceRoomEntry: () => replicationOf(world)?.snapshotsSinceRoomEntry ?? 0,
    openWorldReady: () => simulateRingHasCriticalData(world),
  };
}

/**
 * True outside an Open World Room; in one (the Room's `RoomJoined.openWorld`), true once the Open
 * World path runs and every Chunk the simulate ring wants holds its Critical Data (or the server
 * answered it cannot: `failed`, `refused`). Allocation-free.
 */
export function simulateRingHasCriticalData(world: World): boolean {
  const link = openWorldSourcesOf(world).link(world);
  if (link === null || link.info === null) return true; // not an Open World Room
  const runtime = openWorldRuntimeOf(world);
  if (!runtime.active) return false; // the streaming Frame has not activated it yet
  let simulate = 0;
  const order = runtime.order;
  for (let i = 0; i < order.length; i++) {
    const record = order[i];
    if (record.desired !== "simulate") continue;
    simulate++;
    const data = record.data;
    if (data !== "full" && data !== "failed" && data !== "refused") return false;
  }
  return simulate > 0; // no simulate ring yet: the first position has not been streamed
}

/** The `room-content` queue of one Game. */
export class RoomContentQueue implements WorkQueue {
  readonly name = ROOM_CONTENT_QUEUE;
  readonly #sources: RoomContentSources;
  readonly #pollMs: number;
  #joining = false;
  /** `roomEntries()` when the join started: the join's own Room entry raises it. */
  #baseline = 0;
  #completed = 0;
  #waiters: (() => void)[] = [];
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(sources: RoomContentSources, pollMs = ROOM_CONTENT_POLL_MS) {
    this.#sources = sources;
    this.#pollMs = pollMs;
  }

  /** True while a join waits for its content. */
  get joining(): boolean {
    return this.#joining;
  }

  /**
   * A join starts (or a server-driven Level change): pending until a Room entry processed after
   * this call (the join's `RoomJoined` or the change's `LevelStart`) is followed by a Snapshot.
   * Snapshots of the previous Room or Level, applied before that entry, never count. A second
   * call while joining only moves the baseline (the newer join's entry counts).
   */
  joinStarted(): void {
    this.#joining = true;
    this.#baseline = this.#sources.roomEntries();
  }

  /** The join failed or was cancelled (offline, refused, left): completes it at once. */
  joinEnded(): void {
    if (this.#joining) this.#finish();
  }

  pending(): number {
    if (!this.#joining) return 0;
    const sources = this.#sources;
    if (
      sources.roomEntries() > this.#baseline && sources.snapshotsSinceRoomEntry() > 0 &&
      sources.openWorldReady()
    ) {
      this.#finish();
      return 0;
    }
    return 1;
  }

  completed(): number {
    return this.#completed;
  }

  whenIdle(): Promise<void> {
    if (this.pending() === 0) return Promise.resolve();
    return new Promise<void>((resolve) => {
      this.#waiters.push(resolve);
      this.#schedulePoll();
    });
  }

  /** Stops the poll and resolves every waiter (the Game is stopping). */
  dispose(): void {
    this.#joining = false;
    this.#resolveWaiters();
  }

  #finish(): void {
    this.#joining = false;
    this.#completed++;
    this.#resolveWaiters();
  }

  #resolveWaiters(): void {
    if (this.#timer !== undefined) clearTimeout(this.#timer);
    this.#timer = undefined;
    if (this.#waiters.length === 0) return;
    const waiters = this.#waiters;
    this.#waiters = [];
    for (const resolve of waiters) resolve();
  }

  #schedulePoll(): void {
    if (this.#timer !== undefined) return;
    this.#timer = setTimeout(() => {
      this.#timer = undefined;
      if (this.pending() > 0 && this.#waiters.length > 0) this.#schedulePoll();
    }, this.#pollMs);
  }
}

/**
 * Registers a {@link RoomContentQueue} over `world` in its Work Queue Registry; the returned
 * function unregisters and disposes it.
 */
export function registerRoomContentQueue(
  world: World,
  sources: RoomContentSources = worldRoomContentSources(world),
): { readonly queue: RoomContentQueue; readonly unregister: () => void } {
  const queue = new RoomContentQueue(sources);
  const remove = world.resource("workQueues").register(queue);
  return {
    queue,
    unregister: () => {
      remove();
      queue.dispose();
    },
  };
}
