/**
 * The registry's per-Asset state and the handles that view it (AST-10, M04 §10.4). One record per
 * acquired current Asset ID; every `acquire` returns a new handle (one counted reference) that reads
 * the record live, so a failed handle turns ready when a manifest change makes its Asset loadable,
 * and a hot reload shows up as a `version` bump.
 *
 * Internal module.
 *
 * @module
 */

import type { ToyArtError } from "@toyart/core";
import { assetsErrors } from "../assets_errors.ts";
import type { AssetId, AssetType } from "../asset_id.ts";
import type { AssetHandle, AssetStatus } from "./asset_handle.ts";
import type { AssetLoader } from "./asset_loader.ts";

/** Mutable state of one acquired Asset. */
export interface AssetRecord {
  readonly id: AssetId;
  readonly type: AssetType;
  status: AssetStatus;
  value: unknown;
  error: ToyArtError | undefined;
  /** Increments when a (re)load replaces the value. */
  version: number;
  /** Live handles (acquires minus releases). */
  refs: number;
  /** Increments to invalidate an in-flight load (reload, disposal). */
  generation: number;
  /** The current load's promise: resolves with the value, rejects with the error. */
  ready: Promise<unknown>;
  /** The loader that produced `value` (it disposes it); null for entry values and documents' none. */
  loader: AssetLoader | null;
  /** Manifest hash the value was loaded from (null before the first load finishes). */
  loadedHash: string | null;
  /** True while a load runs (a reload in place keeps the old value and status meanwhile). */
  loading: boolean;
}

/** A promise that never reports an unhandled rejection (its failure is reported through handles and logs). */
export function quiet<T>(promise: Promise<T>): Promise<T> {
  promise.catch(() => {});
  return promise;
}

/** Internal: a new record in the `loading` state with a pending `ready`. */
export function createRecord(id: AssetId, type: AssetType): AssetRecord {
  return {
    id,
    type,
    status: "loading",
    value: undefined,
    error: undefined,
    version: 0,
    refs: 0,
    generation: 0,
    ready: quiet(new Promise<unknown>(() => {})),
    loader: null,
    loadedHash: null,
    loading: false,
  };
}

/** Internal: mark the record ready with `value`. */
export function markReady(record: AssetRecord, value: unknown, hash: string | null): void {
  record.status = "ready";
  record.value = value;
  record.error = undefined;
  record.loadedHash = hash;
  record.version += 1;
  record.loading = false;
}

/** Internal: mark the record failed with `error` (dropping any value). */
export function markFailed(record: AssetRecord, error: ToyArtError): void {
  record.status = "failed";
  record.value = undefined;
  record.error = error;
  record.loader = null;
  record.loading = false;
}

/**
 * Internal: one counted reference to `record`. `onRelease` runs on the first `release()`; a second
 * one throws TAE7009. A released handle reports status "released" and no value.
 */
export function createHandle<T>(record: AssetRecord, onRelease: () => void): AssetHandle<T> {
  let released = false;
  return {
    id: record.id,
    type: record.type,
    get status(): AssetStatus {
      return released ? "released" : record.status;
    },
    get value(): T | undefined {
      return released || record.status !== "ready" ? undefined : record.value as T;
    },
    get error(): ToyArtError | undefined {
      return released ? undefined : record.error;
    },
    get version(): number {
      return record.version;
    },
    get ready(): Promise<T> {
      return record.ready as Promise<T>;
    },
    release(): void {
      if (released) throw assetsErrors.handleReleasedTwice({ id: record.id });
      released = true;
      onRelease();
    },
  };
}
