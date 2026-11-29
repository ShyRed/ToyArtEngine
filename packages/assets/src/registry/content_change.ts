/**
 * Applying one dev content change to the registry (AST-09, M04 §10.9): the client half of the hot
 * reload channel. A changed document's text is kept by hash so its reload needs no fetch; the
 * registry then takes the live manifest (re-fetched when the registry was configured with a
 * manifest path, otherwise the current manifest patched with the change) and reloads every
 * acquired Asset whose hash changed, in place.
 *
 * Internal module.
 *
 * @module
 */

import { type AssetId, assetTypeOf } from "../asset_id.ts";
import type { ContentChange } from "../dev/content_changes.ts";
import { parseManifestBytes, readManifestDocument } from "../manifest/load_manifest.ts";
import type { AssetManifestDocument, AssetManifestEntry } from "../manifest/manifest_format.ts";
import { assetsLog, type AssetStore } from "./asset_store.ts";

/** Most document texts kept for loads that have not happened yet. */
const MAX_KEPT_TEXTS = 64;

/** The current manifest with `change` applied to one entry (null when nothing applies). */
export function patchManifest(
  manifest: Readonly<AssetManifestDocument> | null,
  change: ContentChange,
): AssetManifestDocument | null {
  const base: AssetManifestDocument = manifest ??
    { type: "assetManifest", formatVersion: 1, importer: 0, assets: {} };
  const assets: Record<AssetId, AssetManifestEntry> = { ...base.assets };
  const existing = Object.hasOwn(assets, change.id) ? assets[change.id] : undefined;
  if (change.removed === true) {
    if (existing === undefined) return null;
    delete assets[change.id];
  } else if (existing !== undefined) {
    const size = change.text === undefined
      ? existing.size
      : new TextEncoder().encode(change.text).byteLength;
    assets[change.id] = { ...existing, file: change.file, hash: change.hash, size };
  } else {
    const type = assetTypeOf(change.id);
    if (type === null || change.text === undefined) return null; // a new binary needs the manifest
    assets[change.id] = {
      type,
      file: change.file,
      hash: change.hash,
      size: new TextEncoder().encode(change.text).byteLength,
      deps: [],
    };
  }
  return { ...base, assets };
}

/**
 * Apply `change`: remember a document's text, take the live manifest (`manifestPath` re-fetched
 * through the source, or the current one patched) and reload what changed. Resolves when every
 * reload settled. A failing manifest fetch falls back to the patch and is logged.
 */
export async function applyContentChange(
  store: AssetStore,
  manifestPath: string | null,
  change: ContentChange,
): Promise<void> {
  if (change.text !== undefined && change.removed !== true) {
    store.documentTexts.set(change.hash, change.text);
    // Texts nobody loads (documents not in use) are dropped oldest first.
    while (store.documentTexts.size > MAX_KEPT_TEXTS) {
      store.documentTexts.delete(store.documentTexts.keys().next().value as string);
    }
  }
  let next: Readonly<AssetManifestDocument> | null = null;
  const source = store.options.source;
  if (manifestPath !== null && source !== undefined) {
    try {
      next = parseManifestBytes(await source.fetch(manifestPath), manifestPath);
    } catch (error) {
      assetsLog.warn(`live manifest fetch failed, patching the entry instead: ${String(error)}`);
    }
  }
  if (next === null) {
    const patched = patchManifest(store.view.document, change);
    if (patched === null) return;
    next = readManifestDocument(patched, "content change");
  }
  await store.applyManifest(next);
}
