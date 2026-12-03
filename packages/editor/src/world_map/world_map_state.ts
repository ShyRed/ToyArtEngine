/**
 * The World Map's state per editor session (EDT-21, M13 contract §16.2): zoom, the server's Chunk
 * list, the Chunks selected for an upgrade and the last upgrade's outcome, plus the panel's
 * actions (teleport, refresh, select, upgrade). The panel and the tests share it.
 *
 * @module
 */

import { type Signal, signal } from "@preact/signals";
import type { ChunkKey } from "@toyart/world";
import type { EditorOpenWorldSeam } from "../open_world_seam.ts";
import { chunkId, teleportTarget, WORLD_MAP_ZOOM } from "./world_map_model.ts";
import {
  fetchServerChunks,
  type ServerChunkStatus,
  serverErrorText,
  type ServerUpgradeResult,
  upgradeServerChunks,
  type WorldMapHttp,
} from "./world_map_server.ts";

/** The server Chunk list's loading state. */
export type ServerChunksState =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly chunks: readonly ServerChunkStatus[] }
  | { readonly status: "failed"; readonly message: string };

/** The last upgrade's state. */
export type UpgradeState =
  | { readonly status: "idle" }
  | { readonly status: "running"; readonly count: number }
  | { readonly status: "done"; readonly result: ServerUpgradeResult }
  | { readonly status: "failed"; readonly message: string };

/** The World Map of one session. */
export interface WorldMapState {
  /** Chunks on each side of the centre (16..64). */
  readonly zoom: Signal<number>;
  readonly server: Signal<ServerChunksState>;
  /** Chunk ids ("x,z") selected for an upgrade, in selection order. */
  readonly selected: Signal<readonly string[]>;
  readonly upgrade: Signal<UpgradeState>;
  /** Increments when the seam reports a Chunk change (redraws the canvas). */
  readonly version: Signal<number>;
  /** The last teleport target, or null (tests). */
  readonly lastTeleport: Signal<
    { readonly x: number; readonly y: number; readonly z: number } | null
  >;
  /** A teleport the seam refused (TAE9026 outside bounds), or null. */
  readonly teleportError: Signal<string | null>;
}

const states = new WeakMap<object, WorldMapState>();

/** The World Map state of `session` (created on first use). */
export function worldMapState(session: object): WorldMapState {
  let state = states.get(session);
  if (state === undefined) {
    state = {
      zoom: signal<number>(WORLD_MAP_ZOOM.default),
      server: signal<ServerChunksState>({ status: "idle" }),
      selected: signal<readonly string[]>([]),
      upgrade: signal<UpgradeState>({ status: "idle" }),
      version: signal(0),
      lastTeleport: signal<{ x: number; y: number; z: number } | null>(null),
      teleportError: signal<string | null>(null),
    };
    states.set(session, state);
  }
  return state;
}

/** Teleports the Player to the centre of `key` at terrain height + 2 m. */
export function teleportToChunk(
  state: WorldMapState,
  seam: EditorOpenWorldSeam,
  key: ChunkKey,
): void {
  const target = teleportTarget(key, (x, z) => seam.heightAt(x, z));
  try {
    seam.teleport(target);
    state.lastTeleport.value = target;
    state.teleportError.value = null;
  } catch (error) {
    state.teleportError.value = serverErrorText(error);
  }
}

/** Fetches the server's Chunk list into `state.server`. */
export async function refreshServerChunks(
  state: WorldMapState,
  http: WorldMapHttp,
  worldId: string,
): Promise<void> {
  state.server.value = { status: "loading" };
  try {
    const chunks = await fetchServerChunks(http, worldId);
    state.server.value = { status: "ready", chunks };
  } catch (error) {
    state.server.value = { status: "failed", message: serverErrorText(error) };
  }
}

/** Adds `key` to the upgrade selection, or removes it when selected. */
export function toggleSelected(state: WorldMapState, key: ChunkKey): void {
  const id = chunkId(key);
  const selected = state.selected.peek();
  state.selected.value = selected.includes(id)
    ? selected.filter((known) => known !== id)
    : [...selected, id];
}

/** The selected Chunk Keys. */
export function selectedKeys(state: WorldMapState): ChunkKey[] {
  return state.selected.peek().map((id) => {
    const [x, z] = id.split(",").map(Number);
    return { x, z };
  });
}

/**
 * Upgrades the selected Chunks to the Recipe's current Generator Versions and reports the
 * outcome; then reloads the server list. Nothing selected: nothing is sent.
 */
export async function upgradeSelected(
  state: WorldMapState,
  http: WorldMapHttp,
  worldId: string,
): Promise<void> {
  const keys = selectedKeys(state);
  if (keys.length === 0 || state.upgrade.peek().status === "running") return;
  state.upgrade.value = { status: "running", count: keys.length };
  try {
    const result = await upgradeServerChunks(http, worldId, keys);
    state.upgrade.value = { status: "done", result };
    state.selected.value = [];
  } catch (error) {
    state.upgrade.value = { status: "failed", message: serverErrorText(error) };
    return;
  }
  await refreshServerChunks(state, http, worldId);
}

/** One line about the last upgrade, or null before the first. */
export function upgradeSummary(upgrade: UpgradeState): string | null {
  switch (upgrade.status) {
    case "idle":
      return null;
    case "running":
      return `Upgrading ${upgrade.count} Chunk${upgrade.count === 1 ? "" : "s"}…`;
    case "failed":
      return `Upgrade failed: ${upgrade.message}`;
    case "done": {
      const { upgraded, failed } = upgrade.result;
      return `Upgraded ${upgraded} Chunk${upgraded === 1 ? "" : "s"}, ${failed} failed.`;
    }
  }
}
