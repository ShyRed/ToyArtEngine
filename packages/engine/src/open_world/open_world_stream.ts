/**
 * One Frame of `engine.openWorldStreaming` while the Open World path is active (M13 §8.1, §8.2):
 *
 * 1. the `ChunkStreamer` follows the focus (or jumps on a teleport); its transitions become
 *    requests (`full`/`now` for simulate, `full`/`ahead` for render, `low`/`ahead` for low
 *    detail) and releases (Chunks leaving every ring);
 * 2. each Chunk's data state is read from the stores; bundles are queued for new full data (§9);
 * 3. activation units run nearest first under the `FrameBudget`, whose `begin` takes the physics
 *    time of the last Tick's streamed colliders as carried time; at most one `colliders` unit per
 *    Frame; a unit is never split;
 * 4. Chunks with nothing built that no ring wants are forgotten; `onChunk` listeners and
 *    `whenSettled` waiters are served; the Frame's requests and releases are flushed as one
 *    message each.
 *
 * A refused Chunk (outOfBounds) stays refused (no new wants) until the ring centre moves; then
 * every refused or failed Chunk a ring still wants is requested again. Transient refusals
 * (unavailable, queueFull, outOfRange) never show as refused: `client.chunks` retries them after a
 * back-off, and the hold re-requests a stalled Chunk with `retry`, which lifts any refusal.
 *
 * Loads with the generation code. Internal module.
 *
 * @module
 */

import type { CriticalChunk, CriticalDataStore, Entity, Logger, World } from "@toyart/core";
import type { ChunkWantInput } from "@toyart/net";
import { physicsStats } from "@toyart/physics";
import { chunkGenerationTimingOf } from "@toyart/render";
import type { ChunkKey } from "@toyart/world";
import { readLevelRecipeSetting } from "../critical/critical_setting.ts";
import { type ChunkUnitInputs, nextUnit, runUnit } from "./chunk_units.ts";
import { releaseChunkBundle, updateChunkBundle } from "./chunk_bundles.ts";
import { setContentLod } from "./chunk_entities.ts";
import { recenterFocus } from "./recenter.ts";
import { applyQualityRings } from "../quality/open_world_rings.ts";
import {
  builtStateOf,
  type ChunkRecord,
  chunkRecordKey,
  chunkRecordOf,
  type OpenWorldRuntime,
  reportChunkChanges,
  resolveSettled,
} from "./open_world_runtime.ts";
import { type OpenWorldLink, openWorldSourcesOf } from "./open_world_sources.ts";
import { updateSea } from "./sea.ts";

/** Reused request and release lists. */
const wants: ChunkWantInput[] = [];
const releases: ChunkKey[] = [];

/** The units' inputs, reused for every record and Frame (PERF-05: no per-record literal). */
const unitInputs: { -readonly [K in keyof ChunkUnitInputs]: ChunkUnitInputs[K] } = {
  world: null as unknown as World,
  runtime: null as unknown as OpenWorldRuntime,
  full: null,
  summaries: null,
  layers: null,
  recipe: null,
  log: null as unknown as Logger,
};

/** One streaming Frame (see the module doc). */
export function streamOpenWorld(
  world: World,
  runtime: OpenWorldRuntime,
  link: OpenWorldLink,
  characters: readonly Entity[],
  cameras: readonly Entity[],
  log: Logger,
): void {
  followFocus(world, runtime, link, characters, cameras);
  retryRefusals(runtime, link);
  const sources = openWorldSourcesOf(world);
  const store = sources.criticalData(world);
  const summaries = sources.summaries(world);
  const layers = sources.editLayers(world);
  const recipe = levelRecipeOf(
    (world.resource("level").document?.settings as { recipe?: unknown } | undefined)?.recipe,
  );
  const timing = chunkGenerationTimingOf(world);
  for (const record of runtime.order) {
    readData(record, store?.get(record.key) ?? null, summaries, layers, store, link);
    updateChunkBundle(world, runtime, record, layers?.get(record.key)?.version ?? -1);
    record.generationMs = timing.chunkMs(record.key.x, record.key.z);
  }
  runUnits(world, runtime, store, summaries, layers, recipe, log);
  forgetUnwanted(world, runtime);
  updateSea(world, runtime);
  reportChunkChanges(runtime);
  resolveSettled(runtime);
  link.flush();
}

let recipeValue: unknown = undefined;
let recipeSetting: { readonly name: string; readonly seed: number } | null = null;

/** The Level Recipe setting, read again only when the Level's value changes (no per-Frame copy). */
function levelRecipeOf(value: unknown): { readonly name: string; readonly seed: number } | null {
  if (value !== recipeValue) {
    recipeValue = value;
    recipeSetting = readLevelRecipeSetting(value);
  }
  return recipeSetting;
}

/**
 * When the ring centre moved: forget refusals and request every refused or failed Chunk a ring
 * wants again (a failed Chunk's client want also retries on its own after a back-off).
 */
function retryRefusals(runtime: OpenWorldRuntime, link: OpenWorldLink): void {
  const center = runtime.streamer!.center;
  const last = runtime.refusalCenter;
  if (last.known && last.x === center.x && last.z === center.z) return;
  last.known = true;
  last.x = center.x;
  last.z = center.z;
  link.clearRefused();
  wants.length = 0;
  for (const record of runtime.order) {
    if (record.data !== "refused" && record.data !== "failed") continue;
    if (record.desired === "unloaded") continue;
    wants.push({
      key: record.key,
      detail: record.desired === "lowDetail" ? "low" : "full",
      priority: record.desired === "simulate" ? "now" : "ahead",
    });
    if (record.data === "refused") record.data = "requested"; // a failure stays until new data
  }
  if (wants.length > 0) link.request(wants);
}

/** Step 1: the streamer follows the focus; transitions become requests and releases. */
function followFocus(
  world: World,
  runtime: OpenWorldRuntime,
  link: OpenWorldLink,
  characters: readonly Entity[],
  cameras: readonly Entity[],
): void {
  const streamer = runtime.streamer!;
  const out = runtime.transitions;
  // M18 §11: a Quality switch changes the rings around the same centre first; a move waits for
  // the next Frame.
  let count = runtime.setting === null || link.info === null
    ? 0
    : applyQualityRings(world, runtime, runtime.setting.rings, link.info, streamer, out);
  if (count === 0 && runtime.teleportTo !== null) {
    count = streamer.teleport(runtime.teleportTo, out);
    runtime.motionFrom.known = false; // a teleport is no motion
    runtime.motion.x = 0;
    runtime.motion.z = 0;
    runtime.teleportTo = null;
  } else if (count === 0) {
    const focus = recenterFocus(world, characters, cameras);
    if (focus === null) return;
    updateMotion(runtime, focus.x, focus.z);
    count = streamer.update(focus, out);
  }
  if (count === 0) return;
  wants.length = 0;
  releases.length = 0;
  for (let i = 0; i < count; i++) {
    const transition = out[i];
    const record = chunkRecordOf(runtime, transition.key);
    record.desired = transition.to;
    if (transition.to === "unloaded") {
      releases.push(record.key);
      // The connection no longer follows it: data the stores still hold may go stale or be evicted.
      record.released = true;
      if (record.data !== "refused") record.data = "none";
      continue;
    }
    const detail = transition.to === "lowDetail" ? "low" : "full";
    // A Chunk coming back from "unloaded" is wanted again whatever data it still holds (the
    // connection sends its known revision and edit seq, so the server answers only what changed).
    if (!record.released && transition.from !== "unloaded") {
      if (detail === "low" && (record.data === "full" || record.data === "low")) continue;
      if (detail === "full" && record.data === "full") continue;
    }
    record.released = false;
    wants.push({
      key: record.key,
      detail,
      priority: transition.to === "simulate" ? "now" : "ahead",
    });
    if (record.data !== "full") record.data = "requested";
  }
  if (wants.length > 0) link.request(wants);
  if (releases.length > 0) link.release(releases);
}

/** Movement below this per Frame keeps the last direction of motion, m. */
const MOTION_EPSILON_M = 0.01;

/** Tracks the focus's direction of motion (for prefetch, §9) without allocating. */
function updateMotion(runtime: OpenWorldRuntime, x: number, z: number): void {
  const from = runtime.motionFrom;
  if (!from.known) {
    from.known = true;
    from.x = x;
    from.z = z;
    return;
  }
  const dx = x - from.x, dz = z - from.z;
  const length = Math.hypot(dx, dz);
  if (length < MOTION_EPSILON_M) return;
  runtime.motion.x = dx / length;
  runtime.motion.z = dz / length;
  from.x = x;
  from.z = z;
}

/** Step 2: the record's data state from the stores. */
function readData(
  record: ChunkRecord,
  full: CriticalChunk | null,
  summaries: ChunkUnitInputs["summaries"],
  layers: ChunkUnitInputs["layers"],
  store: CriticalDataStore | null,
  link: OpenWorldLink,
): void {
  if (record.released) return; // stays "none" until wanted again
  if (full !== null) {
    record.data = "full";
    record.revision = full.revision;
  } else if (summaries?.get(record.key)) {
    record.data = record.desired === "lowDetail" || record.data !== "requested"
      ? "low"
      : record.data;
  } else if (store?.failure(record.key) !== undefined) {
    record.data = "failed";
  } else if (record.data === "requested" && link.isRefused(record.key)) {
    record.data = "refused";
  }
  if (layers === null) return;
  // `link.known` reads the same store (and allocates): no layer means edit seq 0.
  const layer = layers.get(record.key);
  record.editSeq = layer?.lastSeq ?? 0;
  record.editOps = layer?.opCount ?? 0;
}

/** Step 3: units under the Frame budget, nearest Chunks first. */
function runUnits(
  world: World,
  runtime: OpenWorldRuntime,
  store: CriticalDataStore | null,
  summaries: ChunkUnitInputs["summaries"],
  layers: ChunkUnitInputs["layers"],
  recipe: { readonly name: string; readonly seed: number } | null,
  log: Logger,
): void {
  const budget = runtime.budget!;
  const center = runtime.streamer!.center;
  sortByDistance(runtime.order, center);
  budget.begin(physicsStats(world).streamedColliderMs);
  let collidersAllowed = true;
  const inputs = unitInputs;
  inputs.world = world;
  inputs.runtime = runtime;
  inputs.summaries = summaries;
  inputs.layers = layers;
  inputs.recipe = recipe;
  inputs.log = log;
  for (const record of runtime.order) {
    if (!budget.hasTime()) break;
    inputs.full = store?.get(record.key) ?? null;
    const unit = nextUnit(record, inputs, collidersAllowed);
    if (unit === null) continue;
    const started = performance.now();
    runUnit(unit, record, inputs);
    budget.spend(performance.now() - started);
    // `rebuild` and `relayer` of a simulate Chunk build colliders too.
    if (unit === "colliders" || (record.collidersBuilt && unit !== "lowTerrain")) {
      collidersAllowed = false;
    }
  }
  inputs.full = null;
  budget.end();
  for (const record of runtime.order) setContentLod(record, center);
}

let sortCenter: ChunkKey = { x: 0, z: 0 };
const byDistance = (a: ChunkRecord, b: ChunkRecord): number =>
  distanceOf(a.key, sortCenter) - distanceOf(b.key, sortCenter) || a.key.x - b.key.x ||
  a.key.z - b.key.z;

function distanceOf(key: ChunkKey, center: ChunkKey): number {
  return Math.max(Math.abs(key.x - center.x), Math.abs(key.z - center.z));
}

/** Sorts nearest first; a steady Frame finds the order sorted already and allocates nothing. */
function sortByDistance(order: ChunkRecord[], center: ChunkKey): void {
  sortCenter = center;
  for (let i = 1; i < order.length; i++) {
    if (byDistance(order[i - 1], order[i]) > 0) {
      order.sort(byDistance);
      return;
    }
  }
}

/** Step 4: forget records no ring wants and nothing is built for (their bundles go). */
function forgetUnwanted(world: World, runtime: OpenWorldRuntime): void {
  let write = 0;
  for (let read = 0; read < runtime.order.length; read++) {
    const record = runtime.order[read];
    if (
      record.desired === "unloaded" && builtStateOf(record) === "unloaded" && !record.stalled
    ) {
      releaseChunkBundle(world, record);
      runtime.chunks.delete(chunkRecordKey(record.key.x, record.key.z));
      continue;
    }
    runtime.order[write++] = record;
  }
  runtime.order.length = write;
}
