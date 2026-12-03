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
 * A refused Chunk (outOfBounds, outOfRange) stays refused (no new wants) until the ring centre
 * moves; then every refused or failed Chunk a ring still wants is requested again. Transient
 * refusals (unavailable, queueFull) never show as refused: `client.chunks` retries them after a
 * back-off, and the hold re-requests a stalled Chunk with `retry`, which lifts any refusal.
 *
 * Loads with the generation code. Internal module.
 *
 * @module
 */

import type { CriticalChunk, CriticalDataStore, Entity, Logger, World } from "@toyart/core";
import type { ChunkWantInput } from "@toyart/net";
import { physicsStats } from "@toyart/physics";
import type { ChunkKey } from "@toyart/world";
import { readLevelRecipeSetting } from "../critical/critical_setting.ts";
import { type ChunkUnitInputs, nextUnit, runUnit } from "./chunk_units.ts";
import { queueChunkBundle } from "./chunk_bundles.ts";
import { setContentLod } from "./chunk_entities.ts";
import { recenterFocus } from "./recenter.ts";
import {
  builtStateOf,
  type ChunkRecord,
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
  const recipe = readLevelRecipeSetting(
    (world.resource("level").document?.settings as { recipe?: unknown } | undefined)?.recipe,
  );
  for (const record of runtime.order) {
    readData(record, store?.get(record.key) ?? null, summaries, layers, store, link);
    if (!record.bundleDone && record.bundle === null && record.data === "full") {
      queueChunkBundle(world, runtime, record);
    }
  }
  runUnits(world, runtime, store, summaries, layers, recipe, log);
  forgetUnwanted(runtime);
  updateSea(world, runtime);
  reportChunkChanges(runtime);
  resolveSettled(runtime);
  link.flush();
}

/**
 * When the ring centre moved: forget refusals and request every refused or failed Chunk a ring
 * wants again (a failed Chunk's client want also retries on its own after a back-off).
 */
function retryRefusals(runtime: OpenWorldRuntime, link: OpenWorldLink): void {
  const center = runtime.streamer!.center;
  const id = `${center.x},${center.z}`;
  if (id === runtime.refusalCenter) return;
  runtime.refusalCenter = id;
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
  let count = 0;
  if (runtime.teleportTo !== null) {
    count = streamer.teleport(runtime.teleportTo, out);
    runtime.teleportTo = null;
  } else {
    const focus = recenterFocus(world, characters, cameras);
    if (focus === null) return;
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
      if (record.data === "requested") record.data = "none";
      continue;
    }
    const detail = transition.to === "lowDetail" ? "low" : "full";
    if (detail === "low" && (record.data === "full" || record.data === "low")) continue;
    if (detail === "full" && record.data === "full") continue;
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

/** Step 2: the record's data state from the stores. */
function readData(
  record: ChunkRecord,
  full: CriticalChunk | null,
  summaries: ChunkUnitInputs["summaries"],
  layers: ChunkUnitInputs["layers"],
  store: CriticalDataStore | null,
  link: OpenWorldLink,
): void {
  const known = link.known(record.key);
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
  const layer = layers?.get(record.key) ?? null;
  record.editSeq = layer?.lastSeq ?? known?.editSeq ?? record.editSeq;
  record.editOps = layer?.opCount ?? record.editOps;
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
  for (const record of runtime.order) {
    if (!budget.hasTime()) break;
    const inputs: ChunkUnitInputs = {
      world,
      runtime,
      full: store?.get(record.key) ?? null,
      summaries,
      layers,
      recipe,
      log,
    };
    const unit = nextUnit(record, inputs, collidersAllowed);
    if (unit === null) continue;
    const started = performance.now();
    runUnit(unit, record, inputs);
    budget.spend(performance.now() - started);
    if (unit === "colliders") collidersAllowed = false;
  }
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

function sortByDistance(order: ChunkRecord[], center: ChunkKey): void {
  sortCenter = center;
  order.sort(byDistance);
}

/** Step 4: forget records no ring wants and nothing is built for. */
function forgetUnwanted(runtime: OpenWorldRuntime): void {
  let write = 0;
  for (let read = 0; read < runtime.order.length; read++) {
    const record = runtime.order[read];
    if (
      record.desired === "unloaded" && builtStateOf(record) === "unloaded" && !record.stalled
    ) {
      runtime.chunks.delete(record.id);
      continue;
    }
    runtime.order[write++] = record;
  }
  runtime.order.length = write;
}
