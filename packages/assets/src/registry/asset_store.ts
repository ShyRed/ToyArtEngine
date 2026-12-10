/**
 * The registry's state and loading engine (AST-01/03/04/10/13, M04 §10.4–§10.5): one record per
 * acquired Asset, loads through the registered loaders (documents through the built-in loader;
 * types without a loader resolve to their manifest entry at once), ref counts with the end-of-Frame
 * disposal queue, budgets, and manifest replacement that reloads changed Assets in place.
 *
 * Internal module: `createAssetRegistry` wraps it in the public {@link AssetRegistry} shape.
 *
 * @module
 */

import {
  type CountedQueue,
  createCountedQueue,
  getLogger,
  type RegistryView,
  type ToyArtError,
} from "@toyart/core";
import { assetsErrors } from "../assets_errors.ts";
import { type AssetId, type AssetType, assetTypeOf } from "../asset_id.ts";
import type { DocumentFormatRegistry } from "../documents/format_registry.ts";
import type { AssetManifestDocument, AssetManifestEntry } from "../manifest/manifest_format.ts";
import { type AssetManifestView, createManifestView } from "../manifest/manifest_view.ts";
import type { AssetSource } from "../sources/asset_source.ts";
import type { AssetHandle } from "./asset_handle.ts";
import type { AssetLoader, AssetLoadResult } from "./asset_loader.ts";
import { type MergedEntry, sourceOf, withMergedEntries } from "./merge_manifest.ts";
import {
  type AssetRecord,
  createHandle,
  createRecord,
  markFailed,
  markReady,
  quiet,
} from "./asset_record.ts";
import {
  type AssetBudgets,
  budgetCategoryOf,
  type BudgetTracker,
  createBudgetTracker,
} from "./budgets.ts";
import { createDisposalQueue } from "./disposal.ts";
import { createDocumentLoader, DOCUMENT_ASSET_TYPES } from "./document_loader.ts";
import { fetchAssetBytes, loadError, selectAssetFile } from "./fetch_asset.ts";
import { diffManifests, type ManifestEntryChange } from "./manifest_changes.ts";

/** Logger category of the registry. */
export const assetsLog = getLogger("assets");

/** What the store needs from the registry options. */
export interface AssetStoreOptions {
  readonly formats: DocumentFormatRegistry;
  readonly source: AssetSource | undefined;
  readonly verifyHashes: boolean;
  readonly checkLeaves: boolean;
  readonly budgets: AssetBudgets;
}

/** Internal: the registry's mutable state and its loading rules. */
export class AssetStore {
  readonly options: AssetStoreOptions;
  readonly loaders = new Map<AssetType, AssetLoader>();
  readonly records = new Map<AssetId, AssetRecord>();
  readonly budget: BudgetTracker;
  readonly documentTexts = new Map<string, string>();
  /** Entries added by `mergeManifest` with their sources (M08 §14.2); kept across base replacements. */
  readonly merged = new Map<AssetId, MergedEntry>();
  /** Called with every manifest change once its reload (if any) settled. */
  onEntryChange: (change: ManifestEntryChange) => void = () => {};
  componentRegistry: RegistryView | null = null;
  view: AssetManifestView = createManifestView(null);
  /** Resolves when the configured manifest is loaded; loads wait for it. */
  manifestReady: Promise<void> = Promise.resolve();
  manifestLoaded = true;
  disposedCount = 0;
  /** The `asset-loads` Work Queue (M24 §3.4): loads started and not settled yet. */
  readonly loads: CountedQueue = createCountedQueue("asset-loads");
  readonly #disposal = createDisposalQueue();
  readonly #logged = new Set<string>();

  constructor(options: AssetStoreOptions) {
    this.options = options;
    this.budget = createBudgetTracker(options.budgets, assetsLog);
    for (const type of DOCUMENT_ASSET_TYPES) {
      this.loaders.set(
        type,
        createDocumentLoader(type, {
          formats: options.formats,
          componentRegistry: () => this.componentRegistry,
          checkLeaves: options.checkLeaves,
        }),
      );
    }
  }

  /** Log `error` once per key. */
  logOnce(key: string, error: ToyArtError, level: "warn" | "error" = "error"): void {
    if (this.#logged.has(key)) return;
    this.#logged.add(key);
    assetsLog[level](error);
  }

  /** A counted handle (alias -> current ID, TAE7013 once per alias); starts loading on first acquire. */
  acquire<T>(id: AssetId): AssetHandle<T> {
    const current = this.view.resolve(id);
    if (current !== undefined && current !== id) {
      this.logOnce(
        `alias:${id}`,
        assetsErrors.assetIdAlias({ alias: id, id: current, file: "an assets.acquire() call" }),
        "warn",
      );
    }
    const key = current ?? id;
    let record = this.records.get(key);
    if (record === undefined) {
      record = createRecord(key, this.view.entry(key)?.type ?? assetTypeOf(key) ?? "data");
      this.records.set(key, record);
      this.startLoad(record);
    }
    record.refs += 1;
    const held = record;
    return createHandle<T>(held, () => {
      held.refs -= 1;
      if (held.refs === 0) this.#disposal.add(held);
    });
  }

  /** Start (or restart) loading `record` from its current manifest entry. */
  startLoad(record: AssetRecord): void {
    const generation = ++record.generation;
    if (this.manifestLoaded && this.#settleWithoutFetch(record)) return;
    record.loading = true;
    if (record.status !== "ready") {
      record.status = "loading";
      record.error = undefined;
    }
    this.loads.started();
    record.ready = quiet(this.#load(record, generation).finally(() => this.loads.finished()));
  }

  /** Unknown IDs fail and types without a loader resolve to their entry, synchronously; true when done. */
  #settleWithoutFetch(record: AssetRecord): boolean {
    const entry = this.view.entry(record.id);
    if (entry === undefined) {
      this.#fail(record, this.#unknown(record.id));
      return true;
    }
    if (this.loaders.has(entry.type)) return false;
    this.#disposeValue(record);
    markReady(record, entry, entry.hash);
    record.loader = null;
    record.ready = Promise.resolve(entry);
    return true;
  }

  #unknown(id: AssetId): ToyArtError {
    return assetsErrors.unknownAssetId({ id, candidates: this.view.similar(id) });
  }

  #fail(record: AssetRecord, error: ToyArtError): void {
    this.logOnce(`fail:${record.id}:${this.view.entry(record.id)?.hash ?? ""}`, error);
    if (record.status === "ready" && record.loading) {
      record.loading = false; // a failed reload keeps the previous value
    } else {
      this.#disposeValue(record);
      markFailed(record, error);
    }
    record.ready = quiet(Promise.reject(error));
  }

  async #load(record: AssetRecord, generation: number): Promise<unknown> {
    try {
      await this.manifestReady;
    } catch (error) {
      if (generation === record.generation) this.#fail(record, loadError(record.id, "", error));
      throw error;
    }
    if (generation !== record.generation) return this.#superseded(record, "");
    if (this.#settleWithoutFetch(record)) return record.ready;
    const entry = this.view.entry(record.id) as AssetManifestEntry;
    const loader = this.loaders.get(entry.type) as AssetLoader;
    const leases: AssetHandle[] = [];
    let result: AssetLoadResult<unknown> | undefined;
    let size = 0;
    let failure: ToyArtError | undefined;
    try {
      const selected = selectAssetFile(record.id, entry, loader.selectFile?.bind(loader));
      const bytes = await fetchAssetBytes(record.id, entry, {
        source: sourceOf(this.merged, record.id, entry, this.options.source),
        verifyHashes: this.options.verifyHashes,
        documentTexts: this.documentTexts,
      }, selected);
      size = bytes.byteLength;
      result = await loader.load(entry, bytes, {
        id: record.id,
        acquire: <D>(dependency: AssetId) => {
          const lease = this.acquire<D>(dependency);
          leases.push(lease);
          return lease;
        },
        log: assetsLog,
      });
    } catch (cause) {
      failure = loadError(record.id, entry.file, cause);
    } finally {
      for (const lease of leases) lease.release();
    }
    if (generation !== record.generation) {
      if (result !== undefined) loader.dispose(result.value); // superseded or released meanwhile
      return this.#superseded(record, entry.file);
    }
    if (failure !== undefined || result === undefined) {
      const error = failure ?? loadError(record.id, entry.file, "the loader returned nothing");
      this.#fail(record, error);
      throw error;
    }
    this.#disposeValue(record);
    markReady(record, result.value, entry.hash);
    record.loader = loader;
    const category = budgetCategoryOf(entry.type);
    this.budget.add(record.id, category, category === "data" ? size : result.gpuBytes);
    return result.value;
  }

  /**
   * The outcome of a load that a newer load or the disposal superseded: the newer load's promise,
   * or TAE7003 when every handle was released (never the superseded promise itself).
   */
  #superseded(record: AssetRecord, file: string): Promise<unknown> {
    if (record.status === "released") {
      return Promise.reject(assetsErrors.assetLoadFailed({
        id: record.id,
        file,
        cause: "every handle was released before it finished loading",
      }));
    }
    return record.ready;
  }

  /** Dispose the record's current value through its loader (no-op for entry values). */
  #disposeValue(record: AssetRecord): void {
    if (record.status !== "ready" || record.loader === null) return;
    try {
      record.loader.dispose(record.value);
    } catch (error) {
      assetsLog.error(loadError(record.id, this.view.entry(record.id)?.file ?? "", error));
    }
    record.loader = null;
    this.budget.remove(record.id);
  }

  /** End of Frame: dispose every Asset whose count reached 0 and was not re-acquired; returns how many. */
  endFrame(): number {
    return this.#disposal.flush((record) => {
      record.generation += 1; // an in-flight load disposes its own result
      this.#disposeValue(record);
      this.budget.remove(record.id);
      record.status = "released";
      record.value = undefined;
      record.loading = false;
      this.records.delete(record.id);
      this.disposedCount += 1;
    });
  }

  /** A newly registered loader takes over records that resolved to their manifest entry. */
  adoptLoader(loader: AssetLoader): void {
    for (const record of this.records.values()) {
      if (record.type === loader.type && record.status === "ready" && record.loader === null) {
        this.startLoad(record);
      }
    }
  }

  /**
   * Replace the manifest (already validated). Acquired Assets whose entry was added, failed before,
   * or changed its file or hash reload in place (the old value stays until the new one is ready);
   * `onEntryChange` runs per change after that reload settled. Resolves when every reload settled.
   */
  applyManifest(base: Readonly<AssetManifestDocument> | null): Promise<void> {
    // Merged entries (uploads) survive a replaced base manifest unless the base now lists the ID.
    const next = withMergedEntries(base, this.merged);
    const changes = diffManifests(this.view.document, next);
    this.view = createManifestView(next);
    const reloads: Promise<void>[] = [];
    for (const change of changes) {
      const record = this.records.get(change.id);
      const entry = change.entry;
      const reload = record !== undefined && entry !== null &&
        (record.status === "failed" || record.loader === null || change.previous === null ||
          change.previous.hash !== entry.hash || change.previous.file !== entry.file);
      if (reload) {
        this.#logged.delete(`fail:${change.id}:${entry.hash}`);
        this.startLoad(record);
        const notify = () => this.onEntryChange(change);
        reloads.push(record.ready.then(notify, notify));
      } else {
        this.onEntryChange(change);
      }
    }
    return Promise.all(reloads).then(() => {});
  }
}
