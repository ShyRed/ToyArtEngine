/**
 * The Asset registry (Resource "assets", M04 §10.5; AST-01/03/04/07/10/12/13): ref-counted handles,
 * preloads, documents, dependencies and usages over the loaded Asset Manifest. Three-free: render
 * registers the mesh and texture loaders; the built-in document loader reads level, prefab,
 * animationGraph and data entries; types without a loader resolve to their manifest entry.
 *
 * @module
 */

import type { Unsubscribe } from "@toyart/core";
import { assetsErrors } from "../assets_errors.ts";
import { asset, type AssetId, type AssetType, assetTypeOf } from "../asset_id.ts";
import { isDevBuild } from "../build_env.ts";
import type { DocumentEnvelope } from "../documents/envelope.ts";
import {
  createDocumentFormatRegistry,
  type DocumentFormatRegistry,
} from "../documents/format_registry.ts";
import { parseManifestBytes, readManifestDocument } from "../manifest/load_manifest.ts";
import type { AssetManifestDocument, AssetManifestEntry } from "../manifest/manifest_format.ts";
import type { AssetManifestView } from "../manifest/manifest_view.ts";
import type { AssetSource } from "../sources/asset_source.ts";
import { checkSupportedFile } from "../unsupported_formats.ts";
import type { AssetGroup, AssetHandle, AssetStatus } from "./asset_handle.ts";
import type { AssetLoader } from "./asset_loader.ts";
import { quiet } from "./asset_record.ts";
import { assetsLog, AssetStore } from "./asset_store.ts";
import { type AssetBudgets, defaultAssetBudgets } from "./budgets.ts";
import { applyContentChange } from "./content_change.ts";
import { isDocumentAssetType } from "./document_loader.ts";
import { loadError } from "./fetch_asset.ts";
import { mergeManifest } from "./merge_manifest.ts";
import { preloadAssets } from "./preload.ts";
import type { LoadProgress } from "./progress.ts";
import { attachRegistrySeams } from "./registry_seams.ts";

/** Options of the registry (createGame({ assets }) and the project's defaults). */
export interface AssetOptions {
  /** Manifest URL/path relative to the source root, or the document itself. Default: none (empty registry). */
  readonly manifest?: string | AssetManifestDocument;
  /** Default: from the project (§14.1): browser httpAssetSource(BASE_URL + contentUrl), headless httpAssetSource(projectContentUrl(project).href); no project: browser BASE_URL + "content/", headless none (TAE7003 on fetch). */
  readonly source?: AssetSource;
  readonly budgets?: Partial<AssetBudgets>;
  /** Dev: verify SHA-256 of fetched bytes against the manifest (TAE7007). Default: dev builds true, production false. */
  readonly verifyHashes?: boolean;
}

/** One manifest change (hot reload, setManifest). */
export interface AssetChange {
  /** The changed Asset's current ID. */
  readonly id: AssetId;
  /** Whether the manifest gained, changed or lost the entry. */
  readonly kind: "added" | "changed" | "removed";
  /** The entry's new content hash; null when it was removed. */
  readonly hash: string | null;
}

/** Counts and memory of the registry. */
export interface AssetStats {
  readonly counts: Readonly<Record<AssetStatus, number>>;
  readonly bytes: { readonly texture: number; readonly mesh: number; readonly data: number };
  readonly budgets: AssetBudgets;
  readonly loaders: readonly AssetType[];
}

/** Resource "assets". */
export interface AssetRegistry {
  /** The registered Data Document formats (`register` a game's own format in Plugin setup). */
  readonly formats: DocumentFormatRegistry;
  /** Read-only view of the current manifest: IDs, entries, aliases, dependencies and usages. */
  readonly manifest: AssetManifestView;
  /** Resolves when the configured manifest is loaded (start() awaits it). */
  readonly ready: Promise<void>;
  /** True when the manifest lists `id` or an alias of it, loaded or not. */
  has(id: AssetId): boolean;
  /** The manifest entry of `id` or of the Asset that lists it as an alias; undefined when unknown. */
  entry(id: AssetId): AssetManifestEntry | undefined;
  /**
   * Counted handle; starts loading on first acquire. An alias (a former ID) maps to the current ID
   * (TAE7013 warning once per alias; the handle's `id` is the current ID). Unknown ID: a failed
   * handle with TAE7001 (did-you-mean), logged once per ID.
   */
  acquire<T = unknown>(id: AssetId): AssetHandle<T>;
  /** Acquire every ID and wait; never rejects for failed Assets (they are listed in `failed`). */
  preload(
    ids: readonly AssetId[],
    options?: {
      readonly onProgress?: (p: LoadProgress) => void;
      readonly signal?: AbortSignal;
    },
  ): Promise<AssetGroup>;
  /** Loaded, migrated, validated, frozen document (a short-lived acquire). TAE7005 when the Asset is not a document. */
  document<T extends DocumentEnvelope>(id: AssetId): Promise<Readonly<T>>;
  /** Already-loaded document or undefined (sync; Systems and Prefab spawns). */
  loadedDocument<T extends DocumentEnvelope>(id: AssetId): Readonly<T> | undefined;
  /** Direct or transitive dependencies (AST-16), sorted, cycles tolerated. */
  dependencies(id: AssetId, options?: { readonly transitive?: boolean }): readonly AssetId[];
  /** Assets that depend on or link to id (direct; transitive with the option; `links: false` leaves links out). */
  usages(
    id: AssetId,
    options?: { readonly transitive?: boolean; readonly links?: boolean },
  ): readonly AssetId[];
  /** TAE7006 for a type that already has a loader. */
  registerLoader(loader: AssetLoader): void;
  /** Replace the manifest (hot reload, tests). Changed hashes reload acquired Assets in place. */
  setManifest(manifest: AssetManifestDocument): void;
  /**
   * Adds or replaces the entries of a second manifest whose files come from `source` (M08 §14.2:
   * the Game server's uploads manifest). An ID the base manifest already lists is skipped with one
   * warning per ID; an ID merged before is replaced. Merged entries survive base manifest
   * replacements (hot reload). TAE7011 for an invalid manifest.
   */
  mergeManifest(manifest: AssetManifestDocument, source: AssetSource): void;
  /** Dev and tests: add or replace one entry (checkSupportedFile, TAE7010). */
  registerEntry(id: AssetId, entry: AssetManifestEntry): void;
  /** Hot reload and manifest changes; called outside phases. */
  onChange(listener: (change: AssetChange) => void): Unsubscribe;
  /** Counts by status, loaded bytes by kind, the budgets and the registered loader types. */
  stats(): AssetStats;
}

/** The configured manifest: fetched through the source (TAE7003, TAE7011) and applied. */
function loadConfiguredManifest(store: AssetStore, file: string): Promise<void> {
  store.manifestLoaded = false;
  return quiet((async () => {
    const source = store.options.source;
    if (source === undefined) {
      throw assetsErrors.assetLoadFailed({
        id: "assetManifest",
        file,
        cause:
          "no asset source is configured (createGame({ project }) or the assets.source option)",
      });
    }
    let bytes: ArrayBuffer;
    try {
      bytes = await source.fetch(file);
    } catch (cause) {
      throw loadError("assetManifest", file, cause);
    }
    const manifest = parseManifestBytes(bytes, file);
    store.manifestLoaded = true;
    void store.applyManifest(manifest); // records acquired meanwhile start loading now
  })());
}

/** Create a registry over `options` (the assets Plugin's Resource; tests may use it directly). */
export function createAssetRegistry(options: AssetOptions = {}): AssetRegistry {
  const formats = createDocumentFormatRegistry();
  const store = new AssetStore({
    formats,
    source: options.source,
    verifyHashes: options.verifyHashes ?? isDevBuild(),
    checkLeaves: isDevBuild(),
    budgets: { ...defaultAssetBudgets(), ...options.budgets },
  });
  const listeners = new Set<(change: AssetChange) => void>();
  store.onEntryChange = (change) => {
    const event: AssetChange = {
      id: change.id,
      kind: change.kind,
      hash: change.entry?.hash ?? null,
    };
    for (const listener of [...listeners]) {
      try {
        listener(event);
      } catch (error) {
        assetsLog.error(`an assets.onChange listener threw for ${change.id}: ${String(error)}`);
      }
    }
  };
  const manifestPath = typeof options.manifest === "string" ? options.manifest : null;
  if (typeof options.manifest === "object") {
    void store.applyManifest(readManifestDocument(options.manifest, "manifest option"));
  }
  const ready = manifestPath === null
    ? Promise.resolve()
    : loadConfiguredManifest(store, manifestPath);
  store.manifestReady = ready;
  const acquire = <T>(id: AssetId): AssetHandle<T> => store.acquire<T>(id);
  /** IDs whose skipped merge was already logged (once per ID). */
  const warnedMerges = new Set<AssetId>();

  const registry: AssetRegistry = {
    formats,
    get manifest(): AssetManifestView {
      return store.view;
    },
    ready,
    has: (id) => store.view.resolve(id) !== undefined,
    entry: (id) => store.view.entry(id),
    acquire,
    preload: (ids, preloadOptions) =>
      preloadAssets(
        { acquire, sizeOf: (id) => store.view.entry(id)?.size ?? 0 },
        ids,
        preloadOptions,
      ),
    async document<T extends DocumentEnvelope>(id: AssetId): Promise<Readonly<T>> {
      const type = store.view.entry(id)?.type ?? assetTypeOf(id);
      if (type !== null && !isDocumentAssetType(type)) {
        throw assetsErrors.assetTypeMismatch({
          site: "assets.document()",
          expected: "document (level, prefab, animationGraph or data)",
          id,
          actual: type,
        });
      }
      const handle = acquire<Readonly<T>>(id);
      try {
        return await handle.ready;
      } finally {
        handle.release();
      }
    },
    loadedDocument<T extends DocumentEnvelope>(id: AssetId): Readonly<T> | undefined {
      const record = store.records.get(store.view.resolve(id) ?? id);
      if (record === undefined || record.status !== "ready" || !isDocumentAssetType(record.type)) {
        return undefined;
      }
      return record.value as Readonly<T>;
    },
    dependencies: (id, dependencyOptions) => store.view.dependencies(id, dependencyOptions),
    usages: (id, usageOptions) => store.view.usages(id, usageOptions),
    registerLoader(loader: AssetLoader): void {
      if (store.loaders.has(loader.type)) {
        throw assetsErrors.duplicateAssetLoader({ type: loader.type });
      }
      store.loaders.set(loader.type, loader);
      store.adoptLoader(loader);
    },
    setManifest(manifest: AssetManifestDocument): void {
      void store.applyManifest(readManifestDocument(manifest, "setManifest()"));
    },
    mergeManifest(manifest: AssetManifestDocument, source: AssetSource): void {
      mergeManifest(
        {
          get document() {
            return store.view.document;
          },
          merged: store.merged,
          apply: (next) => void store.applyManifest(next),
          warn: (message) => assetsLog.warn(message),
        },
        manifest,
        source,
        warnedMerges,
      );
    },
    registerEntry(id: AssetId, entry: AssetManifestEntry): void {
      checkSupportedFile(entry.file);
      asset(id);
      const base: AssetManifestDocument = store.view.document ??
        { type: "assetManifest", formatVersion: 5, importer: 0, assets: {} };
      const next = { ...base, assets: { ...base.assets, [id]: entry } };
      void store.applyManifest(readManifestDocument(next, "registerEntry()"));
    },
    onChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    stats(): AssetStats {
      const counts: Record<AssetStatus, number> = {
        loading: 0,
        ready: 0,
        failed: 0,
        released: store.disposedCount,
      };
      for (const record of store.records.values()) counts[record.status] += 1;
      return {
        counts,
        bytes: store.budget.bytes(),
        budgets: store.options.budgets,
        loaders: [...store.loaders.keys()].sort(),
      };
    },
  };

  let contentChain: Promise<void> = Promise.resolve();
  attachRegistrySeams(registry, {
    endFrame: () => store.endFrame(),
    loads: store.loads,
    assets: () => {
      const ids = new Set([...store.view.ids(), ...store.records.keys()]);
      return [...ids].sort().map((id) => {
        const record = store.records.get(id);
        return {
          id,
          type: record?.type ?? store.view.entry(id)?.type ?? assetTypeOf(id) ?? "data",
          status: record?.status ?? "released",
          refs: record?.refs ?? 0,
          bytes: store.budget.bytesOf(id),
        };
      });
    },
    applyContentChange(change) {
      const next = contentChain.then(() => applyContentChange(store, manifestPath, change));
      contentChain = next.catch((error) => {
        assetsLog.error(`content change for ${change.id} failed: ${String(error)}`);
      });
      return next;
    },
    useComponentRegistry(view) {
      store.componentRegistry = view;
    },
  });
  return registry;
}
