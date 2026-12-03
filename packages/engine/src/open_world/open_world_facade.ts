/**
 * `game.openWorld` (M13 §8.6): the Open World on this client. Every Game has it; outside an Open
 * World Room it is inactive (no Chunks, settled at once). It reads the World's Open World state
 * (`open_world_runtime.ts`); edits go through `game.actions` with the built-in `EditKitPiece` and
 * `EditTerrain` (metres in, millimetres on the wire).
 *
 * @module
 */

import type { Vec3, World } from "@toyart/core";
import { CHUNK_SIZE_M, DEFAULT_STREAMING_RINGS } from "@toyart/world";
import { teleport as teleportBody } from "@toyart/physics";
import { engineErrors } from "../engine_errors.ts";
import { findPlayerCharacter } from "../net/realtime_glue.ts";
import { bundleTotals } from "./chunk_bundles.ts";
import { editKitPiece, editTerrain } from "./open_world_edits.ts";
import {
  builtStateOf,
  chunkInfoOf,
  findChunkRecord,
  isSettled,
  openWorldRuntimeOf,
} from "./open_world_runtime.ts";
import { openWorldSourcesOf } from "./open_world_sources.ts";
import type { GameOpenWorldFacade, OpenWorldStats } from "./open_world_types.ts";

/** Creates `game.openWorld` for `world`. */
export function createOpenWorldFacade(world: World): GameOpenWorldFacade {
  const runtime = openWorldRuntimeOf(world);
  return {
    get active() {
      return runtime.active;
    },
    get rings() {
      return runtime.active ? runtime.rings : DEFAULT_STREAMING_RINGS;
    },
    get bounds() {
      return runtime.active ? runtime.setting?.bounds ?? null : null;
    },
    get center() {
      return runtime.streamer?.center ?? runtime.home;
    },
    get focus() {
      return runtime.focus;
    },
    set focus(entity) {
      runtime.focus = entity;
    },
    chunk(key) {
      const record = findChunkRecord(runtime, key.x, key.z);
      return record === undefined ? null : chunkInfoOf(record);
    },
    chunks(out = []) {
      out.length = 0;
      for (const record of runtime.order) out.push(chunkInfoOf(record));
      return out;
    },
    onChunk(listener) {
      runtime.listeners.add(listener);
      return () => runtime.listeners.delete(listener);
    },
    teleport(position) {
      teleportFocus(world, position);
    },
    whenSettled(options = {}) {
      if (!runtime.active || isSettled(runtime)) return Promise.resolve();
      return new Promise<void>((resolve, reject) => {
        const waiter = { resolve, reject };
        runtime.waiters.push(waiter);
        if (options.timeoutMs === undefined) return;
        const timer = setTimeout(() => {
          const index = runtime.waiters.indexOf(waiter);
          if (index < 0) return;
          runtime.waiters.splice(index, 1);
          reject(new Error(`game.openWorld.whenSettled timed out after ${options.timeoutMs} ms`));
        }, options.timeoutMs);
        waiter.resolve = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    },
    editKitPiece: (key, edit) => editKitPiece(world, key, edit),
    editTerrain: (brush) => editTerrain(world, brush),
    stats: () => openWorldStats(world),
  };
}

/** `game.openWorld.teleport`: TAE9026 outside the bounds; moves the focus, resets the rings. */
function teleportFocus(world: World, position: Readonly<Vec3>): void {
  const runtime = openWorldRuntimeOf(world);
  const bounds = runtime.active ? runtime.setting?.bounds ?? null : null;
  if (bounds !== null) {
    const x = Math.floor(position.x / CHUNK_SIZE_M);
    const z = Math.floor(position.z / CHUNK_SIZE_M);
    if (x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ) {
      throw engineErrors.teleportOutOfBounds({ x: position.x, z: position.z });
    }
  }
  const focus = runtime.focus ?? findPlayerCharacter(world);
  if (focus !== null && world.get(focus) !== undefined) {
    const entity = world.get(focus)!;
    if (entity.rigidBody !== undefined || entity.characterController !== undefined) {
      teleportBody(world, focus, position);
    } else if (entity.transform !== undefined) {
      entity.transform.position.x = position.x;
      entity.transform.position.y = position.y;
      entity.transform.position.z = position.z;
    }
    runtime.lastGood.delete(focus); // a teleport is no walk across a border
  }
  runtime.teleportTo = { x: position.x, y: position.y, z: position.z };
}

/** `game.openWorld.stats()`. */
function openWorldStats(world: World): OpenWorldStats {
  const runtime = openWorldRuntimeOf(world);
  const chunks = { unloaded: 0, lowDetail: 0, render: 0, simulate: 0 };
  for (const record of runtime.order) chunks[builtStateOf(record)]++;
  readGenerationTiming(world, runtime.generation);
  const origin = world.resource("floatingOrigin").position;
  const link = runtime.active ? openWorldSourcesOf(world).link(world) : null;
  return {
    origin: { x: origin.x, y: origin.y, z: origin.z },
    recenters: runtime.recenters,
    activation: runtime.budget === null
      ? { frames: 0, lastMs: 0, maxMs: 0, p95Ms: 0, overBudgetFrames: 0 }
      : { ...runtime.budget.stats },
    generation: { ...runtime.generation },
    chunks,
    outstandingRequests: link?.outstanding ?? 0,
    stalls: runtime.stalls,
    holding: runtime.holding,
    assets: bundleTotals(world),
  };
}

/**
 * Reads the Generation Pool's per-job worker time (`game.generation.stats().jobMs`, M13 §8.6,
 * stream E) defensively: a number (the last job) or `{ jobs, lastMs, maxMs }`; absent: unchanged.
 */
function readGenerationTiming(
  world: World,
  out: { jobs: number; lastMs: number; maxMs: number },
): void {
  const stats = generationStatsOf(world);
  const jobMs = (stats as { readonly jobMs?: unknown } | null)?.jobMs;
  if (typeof jobMs === "number") {
    if (jobMs !== out.lastMs) out.jobs++;
    out.lastMs = jobMs;
    out.maxMs = Math.max(out.maxMs, jobMs);
  } else if (jobMs !== null && typeof jobMs === "object") {
    const timing = jobMs as { jobs?: unknown; lastMs?: unknown; maxMs?: unknown };
    if (typeof timing.jobs === "number") out.jobs = timing.jobs;
    if (typeof timing.lastMs === "number") out.lastMs = timing.lastMs;
    if (typeof timing.maxMs === "number") out.maxMs = timing.maxMs;
  }
}

/** Set by the Game handle: `game.generation.stats` of the World. */
const generationStats = new WeakMap<World, () => unknown>();

/** Binds `game.generation.stats` (the Game handle calls it once). */
export function bindGenerationStats(world: World, stats: () => unknown): void {
  generationStats.set(world, stats);
}

function generationStatsOf(world: World): unknown {
  return generationStats.get(world)?.() ?? null;
}
