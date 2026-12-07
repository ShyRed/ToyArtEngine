/**
 * Merging a second manifest into the running registry (M08 §14.2): the Game server's uploads
 * manifest, whose files come from another Asset source (the server's blob route) than the base
 * manifest. Internal module; the public method is `AssetRegistry.mergeManifest`.
 *
 * @module
 */

import { readManifestDocument } from "../manifest/load_manifest.ts";
import type { AssetManifestDocument, AssetManifestEntry } from "../manifest/manifest_format.ts";
import type { AssetSource } from "../sources/asset_source.ts";
import type { AssetId } from "../asset_id.ts";

/** One merged entry and the source its file comes from. */
export interface MergedEntry {
  readonly entry: AssetManifestEntry;
  readonly source: AssetSource;
}

/** What merging needs from the registry's store. */
export interface MergeTarget {
  /** The current manifest (base plus merged entries), or null. */
  readonly document: Readonly<AssetManifestDocument> | null;
  /** Entries merged so far, by ID (they survive base manifest replacements). */
  readonly merged: Map<AssetId, MergedEntry>;
  /** Applies a validated manifest. */
  apply(manifest: Readonly<AssetManifestDocument>): void;
  /** Logs one warning. */
  warn(message: string): void;
}

/** An empty manifest. */
const EMPTY: AssetManifestDocument = {
  type: "assetManifest",
  formatVersion: 5,
  importer: 0,
  assets: {},
};

/**
 * Adds or replaces the entries of `manifest` (validated first, TAE7011), fetched through `source`.
 * An ID the base manifest already has is skipped with one warning per ID; an ID merged before is
 * replaced. Acquired Assets of changed entries reload in place.
 */
export function mergeManifest(
  target: MergeTarget,
  manifest: AssetManifestDocument,
  source: AssetSource,
  warned: Set<AssetId>,
): void {
  const incoming = readManifestDocument(manifest, `mergeManifest(${source.description})`);
  const current = target.document ?? EMPTY;
  const assets: Record<AssetId, AssetManifestEntry> = { ...current.assets };
  for (const [id, entry] of Object.entries(incoming.assets)) {
    const fromBase = Object.hasOwn(current.assets, id) && !target.merged.has(id);
    if (fromBase) {
      if (!warned.has(id)) {
        warned.add(id);
        target.warn(
          `"${id}" from ${source.description} is skipped: the base Asset Manifest already lists it`,
        );
      }
      continue;
    }
    assets[id] = entry;
    target.merged.set(id, { entry, source });
  }
  target.apply(readManifestDocument({ ...current, assets }, "mergeManifest()"));
}

/**
 * `next` (a replacement base manifest) plus the merged entries it does not list, so a hot reload of
 * the base manifest keeps the uploads. Merged IDs the new base lists are dropped from `merged`.
 */
export function withMergedEntries(
  next: Readonly<AssetManifestDocument> | null,
  merged: Map<AssetId, MergedEntry>,
): Readonly<AssetManifestDocument> | null {
  if (merged.size === 0 || next === null) return next;
  const assets: Record<AssetId, AssetManifestEntry> = { ...next.assets };
  let added = false;
  for (const [id, { entry }] of merged) {
    if (Object.hasOwn(next.assets, id)) {
      // The merged entry itself (re-applied), or a base entry that now wins over it.
      if (!sameFile(next.assets[id], entry)) merged.delete(id);
      continue;
    }
    assets[id] = entry;
    added = true;
  }
  return added ? { ...next, assets } : next;
}

/** The source of `id`'s file: its merged source when `entry` is the merged entry, else `fallback`. */
export function sourceOf(
  merged: ReadonlyMap<AssetId, MergedEntry>,
  id: AssetId,
  entry: AssetManifestEntry,
  fallback: AssetSource | undefined,
): AssetSource | undefined {
  const found = merged.get(id);
  return found !== undefined && sameFile(found.entry, entry) ? found.source : fallback;
}

/** Same file and hash. */
function sameFile(a: AssetManifestEntry, b: AssetManifestEntry): boolean {
  return a.hash === b.hash && a.file === b.file;
}
