/**
 * Where the Open World path gets its data and helpers (M13 §5, §7, §8): the connection's Chunk
 * requests (`client.chunks`), the `criticalData`, `chunkSummaries` and `editLayers` stores, the
 * `ChunkStreamer`, the `FrameBudget` and `recenterTarget`. The defaults read the real ones
 * (`@toyart/net`, `@toyart/world`); tests swap them through {@link useOpenWorldSources}.
 *
 * The parts are narrow structural views (`Pick`s of the real classes), so the engine reads only
 * what it needs and a Resource that is not registered reads as null.
 *
 * Internal module.
 *
 * @module
 */

import type { AssetBundle, AssetPriority, BundleHandle } from "@toyart/assets";
import type { CriticalDataStore, World } from "@toyart/core";
import type {
  ChunkSummaryStore,
  ChunkWantInput,
  EditLayerStore,
  KnownChunk,
  OpenWorldInfoData,
  RealtimeChunks,
} from "@toyart/net";
import {
  type ChunkKey,
  type ChunkStreamer,
  type ChunkStreamerOptions,
  type FrameBudget,
  recenterTarget,
} from "@toyart/world";
import { realtimeGlueOf } from "../net/realtime_glue.ts";
import type { GameActions } from "../net/game_actions.ts";
import type { RecenterTargetFunction } from "./recenter.ts";
import { releaseGameBundle, withAssetBundles } from "./asset_bundles.ts";

/** The connection's Chunk requests (`client.chunks`, M13 §7.1). */
export interface OpenWorldLink {
  /** The server's Open World limits (RoomJoined.openWorld), or null outside an Open World Room. */
  readonly info: OpenWorldInfoData | null;
  readonly outstanding: number;
  request(wants: readonly ChunkWantInput[]): void;
  /** Lifts any refusal of these Chunks and requests them (the hold's re-request, §8.5). */
  retry(wants: readonly ChunkWantInput[]): void;
  release(keys: readonly ChunkKey[]): void;
  known(key: ChunkKey): KnownChunk | null;
  withhold(key: ChunkKey, on: boolean): void;
  /** Sends what `request`/`release` queued, as one message each (once per Frame). */
  flush(): void;
  /** True when the server refused the Chunk since the last `clearRefused()`. */
  isRefused(key: ChunkKey): boolean;
  /** Forgets refusals; the engine calls it when the ring centre moves. */
  clearRefused(): void;
}

/** What the engine reads of a `ChunkStreamer` (`setRings` since M18 §11, optional for doubles). */
export type StreamerView =
  & Pick<
    ChunkStreamer,
    "update" | "teleport" | "stateOf" | "center" | "rings" | "bounds" | "clampToBounds"
  >
  & Partial<Pick<ChunkStreamer, "setRings">>;

/** What the engine reads of a `FrameBudget`. */
export type BudgetView = Pick<FrameBudget, "begin" | "hasTime" | "spend" | "end" | "stats">;

/** What the engine reads of the `chunkSummaries` store. */
export type SummariesView = Pick<ChunkSummaryStore, "get">;

/** What the engine reads of the `editLayers` store. */
export type EditLayersView = Pick<EditLayerStore, "get" | "editedTerrain">;

/** The Open World's data sources and helpers. */
export interface OpenWorldSources {
  link(world: World): OpenWorldLink | null;
  criticalData(world: World): CriticalDataStore | null;
  summaries(world: World): SummariesView | null;
  editLayers(world: World): EditLayersView | null;
  /** Default (undefined): the real `ChunkStreamer`, loaded with the Open World code. */
  createStreamer?(options: ChunkStreamerOptions): StreamerView;
  /** Default (undefined): the real `FrameBudget`, loaded with the Open World code. */
  createBudget?(): BudgetView;
  readonly recenterTarget: RecenterTargetFunction;
  /** `game.actions` for the built-in edit actions; null without a realtime client. */
  actions(world: World): GameActions | null;
  /** Queues an asset bundle (`game.assets.loadBundle`); null without an asset registry. */
  loadBundle(world: World, bundle: AssetBundle, priority: AssetPriority): BundleHandle | null;
  /** Releases a bundle `loadBundle` queued (its Assets no other bundle holds). */
  releaseBundle(world: World, bundleId: string): void;
}

/** True when `world` has a Resource named `name`. */
export function hasResource(world: World, name: string): boolean {
  return world.registry.resources().some((resource) => resource.name === name);
}

function resourceOr<T>(world: World, name: string): T | null {
  return hasResource(world, name) ? world.resource(name as never) as unknown as T : null;
}

/** The real sources. */
export const DEFAULT_OPEN_WORLD_SOURCES: OpenWorldSources = {
  link(world) {
    const client = realtimeGlueOf(world)?.client as
      | { readonly chunks?: RealtimeChunks }
      | undefined;
    return client?.chunks ?? null;
  },
  criticalData: (world) => resourceOr<CriticalDataStore>(world, "criticalData"),
  summaries: (world) => resourceOr<SummariesView>(world, "chunkSummaries"),
  editLayers: (world) => resourceOr<EditLayersView>(world, "editLayers"),
  recenterTarget,
  actions: (world) => realtimeGlueOf(world)?.actions ?? null,
  loadBundle: (world, bundle, priority) =>
    hasResource(world, "assets")
      ? withAssetBundles(world.resource("assets")).loadBundle(bundle, priority)
      : null,
  releaseBundle: releaseGameBundle,
};

const overrides = new WeakMap<World, OpenWorldSources>();

/** The sources of `world`: a test override, else the real ones. */
export function openWorldSourcesOf(world: World): OpenWorldSources {
  return overrides.get(world) ?? DEFAULT_OPEN_WORLD_SOURCES;
}

/** Test seam: replace some sources of `world` (null: back to the real ones). */
export function useOpenWorldSources(world: World, sources: Partial<OpenWorldSources> | null): void {
  if (sources === null) overrides.delete(world);
  else overrides.set(world, { ...DEFAULT_OPEN_WORLD_SOURCES, ...sources });
}
