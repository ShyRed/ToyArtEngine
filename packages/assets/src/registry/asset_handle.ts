/**
 * Asset handles and groups (AST-10, M04 §10.4): counted references to loaded Assets.
 *
 * @module
 */

import type { ToyArtError } from "@toyart/core";
import type { AssetId, AssetType } from "../asset_id.ts";

/** Where an Asset is in its life. */
export type AssetStatus = "loading" | "ready" | "failed" | "released";

/** A counted reference to one Asset. */
export interface AssetHandle<T = unknown> {
  /** The Asset's current ID (an alias acquired maps to it). */
  readonly id: AssetId;
  /** The Asset type, from the manifest entry (or the ID's prefix when the ID is unknown). */
  readonly type: AssetType;
  /** Where the Asset is in its life: loading, ready, failed or released. */
  readonly status: AssetStatus;
  /** The loaded value (undefined until ready). For types without a loader: the manifest entry. */
  readonly value: T | undefined;
  /** The TAE70xx error of a failed load; undefined otherwise. */
  readonly error: ToyArtError | undefined;
  /** Increments when hot reload replaces the value (render compares it). */
  readonly version: number;
  /** Resolves with the value; rejects with the TAE70xx error. */
  readonly ready: Promise<T>;
  /** Drops this reference (TAE7009 when called twice). The value is disposed at the end of the Frame in which the count reached 0, unless re-acquired. */
  release(): void;
}

/** A set of handles acquired together (a Level's dependencies). */
export interface AssetGroup {
  /** Every acquired ID, in request order. */
  readonly ids: readonly AssetId[];
  /** The IDs whose load failed (their handles hold the error); never makes `preload` reject. */
  readonly failed: readonly AssetId[];
  /** Releases every handle of the group once. */
  release(): void;
}
