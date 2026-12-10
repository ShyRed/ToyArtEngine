/**
 * Internal seams of the Asset registry for engine wiring (M04 §10.5, §10.9, §14.1, §14.3): what
 * `@toyart/engine` drives that the public {@link AssetRegistry} does not show. Engine calls
 * `endFrame()` at the end of every browser Frame (after `render.draw`) and at the end of every
 * headless `step()`, connects the dev content channel to `applyContentChange`, hands the Game's
 * Component registry to the document loader, and reads `assets()` for `toyart.assets()`.
 *
 * Exported from `@toyart/assets` for engine only; Games never need it.
 *
 * @module
 */

import type { RegistryView, WorkQueue } from "@toyart/core";
import type { AssetId, AssetType } from "../asset_id.ts";
import type { ContentChange } from "../dev/content_changes.ts";
import type { AssetStatus } from "./asset_handle.ts";
import type { AssetRegistry } from "./asset_registry.ts";

/** One Asset as automation shows it (`toyart.assets()`). */
export interface AssetLeaseInfo {
  readonly id: AssetId;
  readonly type: AssetType;
  /** Handle status; "released" for an Asset that is not loaded. */
  readonly status: AssetStatus;
  /** Live handles (acquires minus releases). */
  readonly refs: number;
  /** Bytes counted toward the budgets (0 when not loaded or without a loader). */
  readonly bytes: number;
}

/** The engine-facing seams of one registry. */
export interface AssetRegistrySeams {
  /**
   * End of Frame (AST-10): dispose every Asset whose count reached 0 in this Frame and was not
   * re-acquired (`loader.dispose`, budgets updated). Returns how many were disposed.
   */
  endFrame(): number;
  /**
   * Since M24 (§3.4): the `asset-loads` Work Queue (loads in flight); the assets Plugin registers
   * it in the World's Work Queue Registry.
   */
  readonly loads: WorkQueue;
  /** Every manifest entry plus every acquired ID outside the manifest, sorted by ID. */
  assets(): readonly AssetLeaseInfo[];
  /**
   * Dev hot reload (AST-09): apply one `toyart:content-changed` event. Changes apply one at a time
   * in arrival order; resolves when the reloads it caused settled (`onChange` listeners have run).
   */
  applyContentChange(change: ContentChange): Promise<void>;
  /** The Game's Component registry, for document validation (the assets Plugin passes `world.registry`). */
  useComponentRegistry(registry: RegistryView | null): void;
}

const seamsByRegistry = new WeakMap<AssetRegistry, AssetRegistrySeams>();

/** Internal: called once by `createAssetRegistry`. */
export function attachRegistrySeams(registry: AssetRegistry, seams: AssetRegistrySeams): void {
  seamsByRegistry.set(registry, seams);
}

/** The seams of a registry made by `createAssetRegistry` (throws for any other object). */
export function assetRegistrySeams(registry: AssetRegistry): AssetRegistrySeams {
  const seams = seamsByRegistry.get(registry);
  if (seams === undefined) {
    throw new TypeError("assetRegistrySeams() needs a registry made by createAssetRegistry()");
  }
  return seams;
}
