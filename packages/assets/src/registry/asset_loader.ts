/**
 * Asset loaders (M04 §10.4): turn bytes into values. Render registers "mesh" and "texture"; the
 * registry owns the document loader.
 *
 * @module
 */

import type { Logger } from "@toyart/core";
import type { AssetId, AssetType } from "../asset_id.ts";
import type { AssetManifestEntry } from "../manifest/manifest_format.ts";
import type { AssetHandle } from "./asset_handle.ts";

/** Turns bytes into a value. Render registers "mesh" and "texture"; the registry owns the document loader. */
export interface AssetLoader<T = unknown> {
  readonly type: AssetType;
  load(
    entry: AssetManifestEntry,
    bytes: ArrayBuffer,
    ctx: AssetLoadContext,
  ): Promise<AssetLoadResult<T>>;
  dispose(value: T): void;
}

/** What a loader's `load` receives besides the bytes. */
export interface AssetLoadContext {
  readonly id: AssetId;
  /** Load a dependency through the registry (counted for the duration of this load only). */
  acquire<D>(id: AssetId): AssetHandle<D>;
  readonly log: Logger;
}

/** What a loader's `load` resolves with. */
export interface AssetLoadResult<T> {
  readonly value: T;
  /** Estimated GPU bytes for budgets (0 for CPU-only values). */
  readonly gpuBytes: number;
}
