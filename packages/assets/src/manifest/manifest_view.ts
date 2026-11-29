/**
 * A read-only view of the loaded Asset Manifest (M04 §10.3, AST-16): lookups with alias
 * resolution, did-you-mean candidates, dependencies and usages.
 *
 * @module
 */

import { didYouMean } from "@toyart/core";
import type { AssetId } from "../asset_id.ts";
import type { AssetManifestDocument, AssetManifestEntry } from "./manifest_format.ts";

/** Read-only view of the registry's current manifest (Resource "assets" `.manifest`). */
export interface AssetManifestView {
  /** The manifest document, or null while none is loaded. */
  readonly document: Readonly<AssetManifestDocument> | null;
  /** Every Asset ID, sorted. */
  ids(): readonly AssetId[];
  /** The entry of an ID or of one of its aliases, or undefined. */
  entry(id: AssetId): AssetManifestEntry | undefined;
  /** The current ID of `id` (itself, or the Asset that lists it in `aliases`), or undefined when unknown. */
  resolve(id: AssetId): AssetId | undefined;
  /** "Did you mean" candidates among the manifest IDs. */
  similar(id: string): readonly AssetId[];
  /** Direct or transitive dependencies (`deps`), sorted, cycles tolerated. */
  dependencies(id: AssetId, options?: { readonly transitive?: boolean }): readonly AssetId[];
  /** Assets that depend on or link to id (direct; transitive with the option; `links: false` leaves links out). */
  usages(
    id: AssetId,
    options?: { readonly transitive?: boolean; readonly links?: boolean },
  ): readonly AssetId[];
}

/** Breadth-first closure of `next` from `start` (start itself excluded), sorted. */
function closure(
  start: AssetId,
  next: (id: AssetId) => readonly AssetId[],
  transitive: boolean,
): readonly AssetId[] {
  const found = new Set<AssetId>();
  const queue: AssetId[] = [...next(start)];
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    if (found.has(id) || id === start) continue;
    found.add(id);
    if (transitive) queue.push(...next(id));
  }
  return [...found].sort();
}

/**
 * Internal: a view over `document` (null = empty manifest). Dependencies and usages follow the
 * manifest's `deps` and `links`; a reference written with a former ID (an alias) counts for the
 * Asset that owns the alias, and a reference to an ID absent from the manifest is kept (it is the
 * missing Asset).
 */
export function createManifestView(
  document: Readonly<AssetManifestDocument> | null,
): AssetManifestView {
  const assets: Readonly<Record<string, AssetManifestEntry>> = document?.assets ?? {};
  const ids = Object.keys(assets).sort();
  const aliasOwner = new Map<AssetId, AssetId>();
  for (const id of ids) {
    for (const alias of assets[id].aliases ?? []) {
      if (!aliasOwner.has(alias) && !Object.hasOwn(assets, alias)) aliasOwner.set(alias, id);
    }
  }
  const resolve = (id: AssetId): AssetId | undefined =>
    Object.hasOwn(assets, id) ? id : aliasOwner.get(id);
  const current = (id: AssetId): AssetId => resolve(id) ?? id;

  // Reverse edges, by current ID: who depends on / links to each Asset.
  const dependents = new Map<AssetId, AssetId[]>();
  const linkers = new Map<AssetId, AssetId[]>();
  const addEdge = (edges: Map<AssetId, AssetId[]>, to: AssetId, from: AssetId): void => {
    const list = edges.get(to);
    if (list === undefined) edges.set(to, [from]);
    else if (!list.includes(from)) list.push(from);
  };
  for (const id of ids) {
    for (const dep of assets[id].deps) addEdge(dependents, current(dep), id);
    for (const link of assets[id].links ?? []) addEdge(linkers, current(link), id);
  }

  return {
    document,
    ids: () => ids,
    entry: (id) => {
      const resolved = resolve(id);
      return resolved === undefined ? undefined : assets[resolved];
    },
    resolve,
    similar: (id) => didYouMean(id, ids),
    dependencies: (id, options = {}) =>
      closure(current(id), (from) => {
        const resolved = resolve(from);
        return resolved === undefined ? [] : assets[resolved].deps.map(current);
      }, options.transitive === true),
    usages: (id, options = {}) => {
      const withLinks = options.links !== false;
      return closure(current(id), (to) => {
        const users = dependents.get(to) ?? [];
        return withLinks ? [...users, ...(linkers.get(to) ?? [])] : users;
      }, options.transitive === true);
    },
  };
}
