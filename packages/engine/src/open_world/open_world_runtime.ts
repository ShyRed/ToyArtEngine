/**
 * The Open World state of one World (M13 §8): whether the Open World path is active, its setting,
 * the Streaming Rings (`ChunkStreamer`), the activation budget, one {@link ChunkRecord} per Chunk the
 * client knows, the focus, Recenter and stall counters, `whenSettled` waiters and `onChunk`
 * listeners. Systems and `game.openWorld` share it; created on first use.
 *
 * Internal module.
 *
 * @module
 */

import type { CriticalChunk, Entity, EntityId, Vec3, World } from "@toyart/core";
import type { AssetPriority, BundleHandle } from "@toyart/assets";
import type { ChunkSummaryData } from "@toyart/net";
import type {
  ChunkKey,
  ChunkState,
  ChunkTransition,
  OpenWorldSetting,
  StreamingRingRadii,
} from "@toyart/world";
import { DEFAULT_STREAMING_RINGS } from "@toyart/world";
import type { QualityLevel } from "@toyart/render";
import type { BudgetView, StreamerView } from "./open_world_sources.ts";
import type { OpenWorldChunkData, OpenWorldChunkInfo } from "./open_world_types.ts";

/** The order of Chunk states, lowest first. */
export const CHUNK_STATE_RANK: Readonly<Record<ChunkState, number>> = /* @__PURE__ */ Object.freeze(
  {
    unloaded: 0,
    lowDetail: 1,
    render: 2,
    simulate: 3,
  },
);

/** What one Chunk's built Entities are (the build target of `critical_build.ts`). */
export interface ChunkEntities {
  readonly entities: Entity[];
  recipeEntity: Entity | null;
  colliders: number;
  objects: number;
  readonly unknownRecipes: Set<string>;
}

/** Creates an empty {@link ChunkEntities}. */
export function createChunkEntities(unknownRecipes: Set<string>): ChunkEntities {
  return { entities: [], recipeEntity: null, colliders: 0, objects: 0, unknownRecipes };
}

/** One Chunk on this client. */
export interface ChunkRecord {
  readonly key: ChunkKey;
  /** "x,z". */
  readonly id: string;
  /** The state the rings want. */
  desired: ChunkState;
  /** Data the client holds (or asked for). */
  data: OpenWorldChunkData;
  /**
   * True from the release of a Chunk leaving every ring until it is wanted again: the connection
   * no longer follows it, so `data` stays "none" even while the stores still hold its data.
   */
  released: boolean;
  /** The low-detail terrain Entity (built from a summary, or full data without one). */
  readonly low: ChunkEntities;
  /** What the low terrain was built from: a summary or full data (null: no low terrain built). */
  lowSummary: ChunkSummaryData | CriticalChunk | null;
  /** Full content without colliders (Recipe Entity, proxies' visuals). */
  readonly content: ChunkEntities;
  /** The Edit Layer's Kit Grids (full content too), updated in place when the layer changes. */
  readonly kitGrids: ChunkEntities;
  /** The Kit Grid Entity of each Edit Layer key ("kit|cellMm|layerMm"). */
  readonly kitGridByKey: Map<string, Entity>;
  /** Critical Data the content was built from. */
  contentData: CriticalChunk | null;
  /** Edit Layer version the content was built with (-1: no layer). */
  contentLayerVersion: number;
  /** Heightfield, proxy colliders and wall boxes. */
  readonly colliders: ChunkEntities;
  /** True once the colliders unit ran (also when the Chunk has nothing that collides). */
  collidersBuilt: boolean;
  /** Edit Layer version the colliders were built with. */
  collidersLayerVersion: number;
  /** Critical Data revision and Edit Layer seq and op count, for info. */
  revision: number;
  editSeq: number;
  editOps: number;
  /** True while an owned Entity is held at its border (WLD-17). */
  stalled: boolean;
  /** Tick the current stall started (-1: none); TAE9027 logged for this stall. */
  stallSince: number;
  stallWarned: boolean;
  /** Cosmetic generation of its Recipe Entity, ms (null before). */
  generationMs: number | null;
  /** The Chunk's asset bundle (§9), once queued. */
  bundle: BundleHandle | null;
  bundleDone: boolean;
  /** The Asset IDs the held bundle was queued with (null: no bundle held). */
  bundleAssets: string[] | null;
  /** The priority it was queued (or last raised) with. */
  bundlePriority: AssetPriority | null;
  /** The Edit Layer version its Asset list was computed for (-1: none). */
  bundleLayerVersion: number;
  /** The info last given to `onChunk` listeners (to report only changes). */
  reported: OpenWorldChunkInfo | null;
  /** The built state last counted in {@link OpenWorldRuntime.chunkBuilds}. */
  countedState: ChunkState;
}

/** The Open World state of one World. */
export interface OpenWorldRuntime {
  /** True in an Open World Room (§8.1). */
  active: boolean;
  /** The Level load the activation was decided for (re-decided on change). */
  decidedFor: unknown;
  /** TAE9025 logged for this Level load. */
  warnedOffline: boolean;
  setting: OpenWorldSetting | null;
  rings: StreamingRingRadii;
  /** The Quality the rings were clamped for (M18 §11); null without a renderer. */
  ringsQuality: QualityLevel | null;
  /** The home Chunk (the Level's `chunk`). */
  home: ChunkKey;
  streamer: StreamerView | null;
  budget: BudgetView | null;
  /** Records by {@link chunkRecordKey} (a number, so lookups allocate nothing). */
  readonly chunks: Map<number, ChunkRecord>;
  /** Records in build order (rebuilt when Chunks come and go). */
  readonly order: ChunkRecord[];
  readonly transitions: ChunkTransition[];
  /** `game.openWorld.focus`. */
  focus: EntityId | null;
  /** A teleport waiting for the next streaming update. */
  teleportTo: Vec3 | null;
  /** The focus's direction of motion in x and z (a unit vector; 0, 0 while it stands). */
  readonly motion: { x: number; z: number };
  /** The focus position the motion was last measured from. */
  readonly motionFrom: { known: boolean; x: number; z: number };
  recenters: number;
  stalls: number;
  /** Built-state changes of every record so far (the `open-world-chunks` queue's `completed`). */
  chunkBuilds: number;
  holding: boolean;
  /** Tick the current hold began (-1: none); the hint shows after 300 ms. */
  holdSince: number;
  /** Last Tick an Entity was held (-1: none); gaps up to `HOLD_GAP_TICKS` keep the hold going. */
  lastHeldTick: number;
  /**
   * The last position (x, y, z) of each held-capable Entity inside a Chunk with colliders; typed
   * arrays, so the per-Tick copy allocates nothing.
   */
  readonly lastGood: Map<EntityId, Float64Array>;
  /**
   * The held position (x, y, z) of each Entity the spawn hold keeps in a Chunk without colliders
   * (never stood in a built Chunk, or jumped past the neighbouring Chunks).
   */
  readonly spawnHeld: Map<EntityId, Float64Array>;
  /** Simulate-ring Chunks frozen bodies belong to. */
  readonly frozen: Map<EntityId, string>;
  readonly waiters: Array<{ resolve: () => void; reject: (error: Error) => void }>;
  /**
   * `whenIdle()` waiters of the `open-world-chunks` Work Queue: resolved once
   * {@link pendingChunkBuilds} is 0 (low-detail Chunks included, unlike `whenSettled`).
   */
  readonly idleWaiters: Array<() => void>;
  readonly listeners: Set<(info: OpenWorldChunkInfo) => void>;
  /** The sea Entity (§10.1), or null. */
  sea: Entity | null;
  readonly unknownRecipes: Set<string>;
  /** The ring centre refusals were last cleared for (`known` false before the first update). */
  readonly refusalCenter: { known: boolean; x: number; z: number };
}

const runtimes = new WeakMap<World, OpenWorldRuntime>();

/** The Open World state of `world` (created on first use). */
export function openWorldRuntimeOf(world: World): OpenWorldRuntime {
  let runtime = runtimes.get(world);
  if (runtime === undefined) {
    runtime = {
      active: false,
      decidedFor: undefined,
      warnedOffline: false,
      setting: null,
      rings: DEFAULT_STREAMING_RINGS,
      ringsQuality: null,
      home: { x: 0, z: 0 },
      streamer: null,
      budget: null,
      chunks: new Map(),
      order: [],
      transitions: [],
      focus: null,
      teleportTo: null,
      motion: { x: 0, z: 0 },
      motionFrom: { known: false, x: 0, z: 0 },
      recenters: 0,
      stalls: 0,
      chunkBuilds: 0,
      holding: false,
      holdSince: -1,
      lastHeldTick: -1,
      lastGood: new Map(),
      spawnHeld: new Map(),
      frozen: new Map(),
      waiters: [],
      idleWaiters: [],
      listeners: new Set(),
      sea: null,
      unknownRecipes: new Set(),
      refusalCenter: { known: false, x: 0, z: 0 },
    };
    runtimes.set(world, runtime);
  }
  return runtime;
}

/** The record of `key`, created (unloaded) when missing. */
export function chunkRecordOf(runtime: OpenWorldRuntime, key: ChunkKey): ChunkRecord {
  const mapKey = chunkRecordKey(key.x, key.z);
  let record = runtime.chunks.get(mapKey);
  if (record === undefined) {
    record = {
      key: { x: key.x, z: key.z },
      id: `${key.x},${key.z}`,
      desired: "unloaded",
      data: "none",
      released: false,
      low: createChunkEntities(runtime.unknownRecipes),
      lowSummary: null,
      content: createChunkEntities(runtime.unknownRecipes),
      kitGrids: createChunkEntities(runtime.unknownRecipes),
      kitGridByKey: new Map(),
      contentData: null,
      contentLayerVersion: -1,
      colliders: createChunkEntities(runtime.unknownRecipes),
      collidersBuilt: false,
      collidersLayerVersion: -1,
      revision: 0,
      editSeq: 0,
      editOps: 0,
      stalled: false,
      stallSince: -1,
      stallWarned: false,
      generationMs: null,
      bundle: null,
      bundleDone: false,
      bundleAssets: null,
      bundlePriority: null,
      bundleLayerVersion: -1,
      reported: null,
      countedState: "unloaded",
    };
    runtime.chunks.set(mapKey, record);
    runtime.order.push(record);
  }
  return record;
}

/** The record of the Chunk with key (x, z), or undefined. */
export function findChunkRecord(
  runtime: OpenWorldRuntime,
  x: number,
  z: number,
): ChunkRecord | undefined {
  return runtime.chunks.get(chunkRecordKey(x, z));
}

/**
 * The map key of Chunk (x, z) in {@link OpenWorldRuntime.chunks}: one number, unique for |z| below
 * 2^20 (Chunk Keys stay far inside that), so the hold's per-Tick lookups build no strings.
 */
export function chunkRecordKey(x: number, z: number): number {
  return x * 0x200000 + z;
}

/** The built state of a record: colliders → simulate, content → render, low terrain → lowDetail. */
export function builtStateOf(record: ChunkRecord): ChunkState {
  if (record.collidersBuilt) return "simulate";
  if (record.contentData !== null) return "render";
  if (record.lowSummary !== null) return "lowDetail";
  return "unloaded";
}

/** True when the record has its colliders (built for the simulate ring). */
export function hasColliders(record: ChunkRecord): boolean {
  return builtStateOf(record) === "simulate";
}

/** The public info of a record. */
export function chunkInfoOf(record: ChunkRecord): OpenWorldChunkInfo {
  const state = builtStateOf(record);
  return {
    key: record.key,
    state,
    desired: record.desired,
    data: record.data,
    revision: record.revision,
    editSeq: record.editSeq,
    editOps: record.editOps,
    colliders: state === "simulate",
    stalled: record.stalled,
    generationMs: record.generationMs,
  };
}

/**
 * True when every simulate and render Chunk is built at its desired state. A teleport the next
 * streaming Frame has not applied yet is not settled: the rings still describe the old place.
 */
export function isSettled(runtime: OpenWorldRuntime): boolean {
  if (runtime.teleportTo !== null) return false;
  for (const record of runtime.order) {
    if (record.desired !== "simulate" && record.desired !== "render") continue;
    if (builtStateOf(record) !== record.desired) return false;
  }
  return true;
}

/**
 * Chunks not yet built at their desired state: the `open-world-chunks` Work Queue's `pending()`
 * (M24 §3.4), plus 1 for a teleport not applied yet. 0 while inactive. Allocation-free.
 *
 * Every desired state counts, low detail and unloading included: each of those builds changes
 * `chunkBuilds` (the queue's `completed()`), so a settled Game builds no ring-6 terrain and tears
 * nothing down during a measurement. A low-detail Chunk the server refused (outside the Game
 * World) is not pending: nothing arrives for it until the ring centre moves.
 */
export function pendingChunkBuilds(runtime: OpenWorldRuntime): number {
  if (!runtime.active) return 0;
  let pending = runtime.teleportTo === null ? 0 : 1;
  const order = runtime.order;
  for (let i = 0; i < order.length; i++) {
    const record = order[i];
    const desired = record.desired;
    if (desired === "lowDetail" && record.data === "refused") continue;
    if (builtStateOf(record) !== desired) pending++;
  }
  return pending;
}

/** Counts every record whose built state changed since the last call. Allocation-free. */
function countChunkBuilds(runtime: OpenWorldRuntime): void {
  const order = runtime.order;
  for (let i = 0; i < order.length; i++) {
    const record = order[i];
    const state = builtStateOf(record);
    if (state === record.countedState) continue;
    record.countedState = state;
    runtime.chunkBuilds++;
  }
}

/**
 * Resolves every `whenSettled` waiter once settled (or when the Open World is inactive). Also
 * counts built-state changes for the `open-world-chunks` Work Queue and resolves its `whenIdle`
 * waiters once nothing is pending (every streaming Frame).
 */
export function resolveSettled(runtime: OpenWorldRuntime): void {
  countChunkBuilds(runtime);
  if (runtime.idleWaiters.length > 0 && pendingChunkBuilds(runtime) === 0) {
    for (const resolve of runtime.idleWaiters.splice(0)) resolve();
  }
  if (runtime.waiters.length === 0) return;
  if (runtime.active && !isSettled(runtime)) return;
  for (const waiter of runtime.waiters.splice(0)) waiter.resolve();
}

/** Reports changed Chunk infos to `onChunk` listeners. */
export function reportChunkChanges(runtime: OpenWorldRuntime): void {
  if (runtime.listeners.size === 0) return;
  for (const record of runtime.order) {
    const previous = record.reported;
    const state = builtStateOf(record);
    if (
      previous !== null && previous.state === state && previous.desired === record.desired &&
      previous.data === record.data && previous.revision === record.revision &&
      previous.editSeq === record.editSeq && previous.stalled === record.stalled &&
      previous.generationMs === record.generationMs
    ) continue;
    const info = chunkInfoOf(record);
    record.reported = info;
    for (const listener of [...runtime.listeners]) listener(info);
  }
}
