/**
 * Starting and stopping the Open World path (M13 §8.1): it runs when the current Level has
 * `settings.openWorld` and the client is in that Level's Room with `RoomJoined.openWorld`
 * (`client.chunks.info`). Offline it logs TAE9025 once per Level load and the M12 path builds the
 * home Chunk. Leaving the Room (or loading another Level) unloads every streamed Chunk.
 *
 * Internal module.
 *
 * @module
 */

import type { Logger, World } from "@toyart/core";
import { freezeBody } from "@toyart/physics";
import {
  ChunkStreamer,
  FrameBudget,
  levelChunkKey,
  type LevelDocument,
  type OpenWorldSetting,
  readOpenWorldSetting,
  type StreamingRingRadii,
} from "@toyart/world";
import { engineErrors } from "../engine_errors.ts";
import { criticalConnectivityOf } from "../critical/critical_runtime.ts";
import { clearChunkEntities } from "./chunk_entities.ts";
import { type OpenWorldRuntime, openWorldRuntimeOf, resolveSettled } from "./open_world_runtime.ts";
import type { OpenWorldLink } from "./open_world_sources.ts";
import { openWorldSourcesOf } from "./open_world_sources.ts";

/** The identity of the current Level load (a hot reload keeps it). */
function levelLoadOf(world: World): unknown {
  const control = world.resource("level");
  const serial = (control as { readonly loadSerial?: number }).loadSerial;
  return serial ?? control.document ?? control.current;
}

/** The current Level's Open World setting, or null (also for an invalid one: the Level logs it). */
function settingOf(document: LevelDocument | null): OpenWorldSetting | null {
  if (document === null) return null;
  try {
    return readOpenWorldSetting(document);
  } catch {
    return null; // TAE7503 is reported by the Level load and save
  }
}

/**
 * Re-decides whether the Open World path runs; returns the link while active. Cheap when nothing
 * changed (the Level load and the link's info are compared by reference).
 */
export function updateActivation(world: World, log: Logger): OpenWorldLink | null {
  const runtime = openWorldRuntimeOf(world);
  const sources = openWorldSourcesOf(world);
  const link = sources.link(world);
  const info = link?.info ?? null;
  const level = levelLoadOf(world);
  if (
    level === runtime.decidedFor && runtime.active === (info !== null && runtime.setting !== null)
  ) {
    return runtime.active ? link : null;
  }
  const levelChanged = level !== runtime.decidedFor;
  runtime.decidedFor = level;
  const control = world.resource("level");
  const document = control.document as LevelDocument | null;
  if (levelChanged) {
    runtime.setting = settingOf(document);
    runtime.warnedOffline = false;
  }
  const shouldRun = runtime.setting !== null && info !== null && link !== null;
  if (runtime.active && (!shouldRun || levelChanged)) deactivate(world, runtime, link);
  if (!shouldRun) {
    const offline = criticalConnectivityOf(world) === "offline";
    if (runtime.setting !== null && offline && !runtime.warnedOffline) {
      runtime.warnedOffline = true;
      log.warn(
        engineErrors.openWorldNeedsRoom({ level: control.currentId ?? control.current ?? "" }),
      );
    }
    resolveSettled(runtime);
    return null;
  }
  const setting = runtime.setting!;
  runtime.active = true;
  runtime.home = document === null ? { x: 0, z: 0 } : levelChunkKey(document);
  runtime.rings = ringsOf(setting.rings, info!);
  const options = { rings: runtime.rings, bounds: setting.bounds };
  runtime.streamer = sources.createStreamer?.(options) ?? new ChunkStreamer(options);
  runtime.budget = sources.createBudget?.() ?? new FrameBudget();
  return link;
}

/** The Level's rings, never beyond what the server enforces. */
function ringsOf(
  rings: StreamingRingRadii,
  info: NonNullable<OpenWorldLink["info"]>,
): StreamingRingRadii {
  const lowDetail = Math.min(rings.lowDetail, info.lowDetailRadius);
  const render = Math.min(rings.render, info.renderRadius, lowDetail);
  const simulate = Math.min(rings.simulate, info.simulateRadius, render);
  return Object.freeze({ simulate, render, lowDetail });
}

/** Unloads every streamed Chunk, releases them and unfreezes the bodies frozen for them. */
export function deactivate(
  world: World,
  runtime: OpenWorldRuntime,
  link: OpenWorldLink | null,
): void {
  const sources = openWorldSourcesOf(world);
  // Farthest first: the client keeps the last released Chunks (its released-Chunk cache), so the
  // Chunks around the centre keep their Critical Data and Edit Layers for a rejoin's resync.
  const center = runtime.streamer?.center ?? runtime.home;
  const distance = (key: { x: number; z: number }) =>
    Math.max(Math.abs(key.x - center.x), Math.abs(key.z - center.z));
  const keys = runtime.order.map((record) => record.key)
    .sort((a, b) => distance(b) - distance(a));
  for (const record of runtime.order) {
    clearChunkEntities(world, record);
    if (record.bundleAssets !== null) sources.releaseBundle(world, `chunk:${record.id}`);
  }
  runtime.chunks.clear();
  runtime.order.length = 0;
  if (link !== null && keys.length > 0) link.release(keys);
  for (const entity of runtime.frozen.keys()) {
    if (world.get(entity) !== undefined) freezeBody(world, entity, false);
  }
  runtime.frozen.clear();
  runtime.lastGood.clear();
  runtime.spawnHeld.clear();
  if (runtime.sea !== null && world.get(runtime.sea.id) === runtime.sea) {
    world.despawn(runtime.sea);
  }
  runtime.sea = null;
  runtime.active = false;
  runtime.streamer = null;
  runtime.budget = null;
  runtime.holding = false;
  runtime.holdSince = -1;
  runtime.lastHeldTick = -1;
  resolveSettled(runtime);
}
