/**
 * Manifest diffs (M04 §10.5, §10.9): which Assets a new manifest adds, changes or removes. Drives
 * `setManifest` (reload acquired Assets in place) and the dev content plugin's change events.
 *
 * Internal module.
 *
 * @module
 */

import type { AssetId } from "../asset_id.ts";
import type { AssetManifestDocument, AssetManifestEntry } from "../manifest/manifest_format.ts";

/** One Asset that differs between two manifests. */
export interface ManifestEntryChange {
  readonly id: AssetId;
  readonly kind: "added" | "changed" | "removed";
  /** The entry in the new manifest (null when removed). */
  readonly entry: AssetManifestEntry | null;
  /** The entry in the old manifest (null when added). */
  readonly previous: AssetManifestEntry | null;
}

/** True when two entries hold the same data (key order ignored). */
export function sameEntry(a: AssetManifestEntry, b: AssetManifestEntry): boolean {
  return stableJson(a) === stableJson(b);
}

/** JSON text with object keys sorted (for structural comparison only). */
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) return item;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(item).sort()) {
      sorted[key] = (item as Record<string, unknown>)[key];
    }
    return sorted;
  });
}

/** Every Asset added, changed (any entry field) or removed from `before` to `after`, sorted by ID. */
export function diffManifests(
  before: Readonly<AssetManifestDocument> | null,
  after: Readonly<AssetManifestDocument> | null,
): readonly ManifestEntryChange[] {
  const old: Readonly<Record<string, AssetManifestEntry>> = before?.assets ?? {};
  const next: Readonly<Record<string, AssetManifestEntry>> = after?.assets ?? {};
  const ids = new Set([...Object.keys(old), ...Object.keys(next)]);
  const changes: ManifestEntryChange[] = [];
  for (const id of [...ids].sort()) {
    const previous = Object.hasOwn(old, id) ? old[id] : null;
    const entry = Object.hasOwn(next, id) ? next[id] : null;
    if (previous === null && entry !== null) changes.push({ id, kind: "added", entry, previous });
    else if (previous !== null && entry === null) {
      changes.push({ id, kind: "removed", entry, previous });
    } else if (previous !== null && entry !== null && !sameEntry(previous, entry)) {
      changes.push({ id, kind: "changed", entry, previous });
    }
  }
  return changes;
}
