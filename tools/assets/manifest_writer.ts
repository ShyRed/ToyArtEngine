/**
 * The Asset Manifest writer (M04 §10.3, §11.2 steps 3, 7, 8): canonical `assets.manifest.json`
 * (entries sorted by Asset ID, lists sorted, empty optional lists dropped, `formatDocument` text)
 * and the skip-unchanged rule that lets a second import write nothing.
 *
 * @module
 */

import {
  type AssetManifestDocument,
  type AssetManifestEntry,
  assetManifestFormat,
  assetsErrors,
  formatDocument,
  loadDocument,
} from "@toyart/assets";

/**
 * Version of the import tool; a bump re-imports every Asset (manifest `importer`). 2: UVs without
 * a referencing glTF material are kept (`prune({ keepAttributes: true })`). 3: audio Assets and
 * manifest format 2 (M14 §4.3). 4: audio `bitrateKbps` in `meta` and `alternates` (M18 §11).
 */
export const IMPORTER_VERSION = 4;

/** UTF-16 code-unit order (never locale order). */
function byCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** A canonical copy of an entry: sorted `deps`, `links`, `aliases`; empty `links`/`aliases` dropped. */
export function canonicalEntry(entry: AssetManifestEntry): AssetManifestEntry {
  const links = [...new Set(entry.links ?? [])].sort(byCodeUnits);
  const aliases = [...new Set(entry.aliases ?? [])].sort(byCodeUnits);
  return {
    type: entry.type,
    file: entry.file,
    hash: entry.hash,
    size: entry.size,
    deps: [...new Set(entry.deps)].sort(byCodeUnits),
    ...(links.length > 0 ? { links } : {}),
    ...(aliases.length > 0 ? { aliases } : {}),
    ...(entry.import === undefined ? {} : { import: entry.import }),
    ...(entry.source === undefined ? {} : { source: entry.source }),
    ...(entry.meta === undefined ? {} : { meta: entry.meta }),
    ...(entry.alternates === undefined || entry.alternates.length === 0
      ? {}
      : { alternates: entry.alternates }),
  };
}

/** The manifest document of `entries` (sorted by Asset ID), with an optional `$schema`. */
export function buildManifest(
  entries: Readonly<Record<string, AssetManifestEntry>>,
  schema: string | null,
): AssetManifestDocument {
  const assets: Record<string, AssetManifestEntry> = {};
  for (const id of Object.keys(entries).sort(byCodeUnits)) assets[id] = canonicalEntry(entries[id]);
  return {
    ...(schema === null ? {} : { $schema: schema }),
    type: "assetManifest",
    formatVersion: 5,
    importer: IMPORTER_VERSION,
    assets,
  } as AssetManifestDocument;
}

/** The manifest's canonical file text. */
export function manifestText(manifest: AssetManifestDocument): string {
  return formatDocument(manifest);
}

/** Parses a committed manifest (TAE7011 when it is not a valid manifest document). */
export function parseManifest(file: string, text: string): AssetManifestDocument {
  try {
    return loadDocument(assetManifestFormat, JSON.parse(text), { registry: null, file });
  } catch (error) {
    // A parameter named `cause` becomes the error's cause (core defineErrors).
    const params = { file, count: 1, cause: error };
    throw assetsErrors.invalidManifest(params);
  }
}

/** Deep equality of two JSON values (order of object keys ignored). */
export function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((key) =>
    Object.hasOwn(b, key) &&
    jsonEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])
  );
}

/** What the skip-unchanged rule compares. */
export interface ReuseCheck {
  /** The previous manifest (null on the first import). */
  readonly previous: AssetManifestDocument | null;
  readonly id: string;
  /** "sha256-<hex>" of the current source bytes. */
  readonly sourceHash: string;
  /** The current resolved import settings. */
  readonly importSettings: unknown;
  /** "sha256-<hex>" of the output file currently on disk, or null when it is missing. */
  readonly outputHash: string | null;
}

/**
 * §11.2 step 3: the previous entry is reused when its `source.hash`, resolved `import` settings and
 * the manifest `importer` equal the current ones and the output file exists with `hash`.
 */
export function reusableEntry(check: ReuseCheck): AssetManifestEntry | null {
  const entry = check.previous?.assets[check.id];
  if (entry === undefined || check.previous?.importer !== IMPORTER_VERSION) return null;
  if (entry.source?.hash !== check.sourceHash) return null;
  if (!jsonEqual(entry.import, check.importSettings)) return null;
  if (check.outputHash === null || check.outputHash !== entry.hash) return null;
  return entry;
}
