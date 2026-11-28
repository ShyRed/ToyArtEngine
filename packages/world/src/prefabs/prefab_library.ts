/**
 * The Prefab library (Resource "prefabs", M04 §7.2, §7.3): resolved Prefabs cached by Asset ID.
 * Any change the Asset registry reports (hot reload, a new manifest) clears the cache, so a cached
 * Prefab always matches the documents of its chain.
 *
 * @module
 */

import type { AssetRegistry } from "@toyart/assets";
import {
  defineResource,
  type ResourceDefinition,
  type ToyArtError,
  type World,
} from "@toyart/core";
import { worldErrors } from "../world_errors.ts";
import type { PrefabDocument } from "./prefab_document.ts";
import { type PrefabSource, type ResolvedPrefabInternal, resolvePrefab } from "./resolve_prefab.ts";

/** One entity of a resolved Prefab. */
export interface ResolvedEntry {
  /** "" for the root, "lid", "gear/arm" for nested children. */
  readonly path: string;
  /** The Prefab that contributed the entry. */
  readonly prefab: string;
  /** Complete document-form Component map. */
  readonly data: Readonly<Record<string, unknown>>;
}

/** A Prefab flattened: variants, nesting and overrides applied. */
export interface ResolvedPrefab {
  readonly id: string;
  readonly entries: readonly ResolvedEntry[];
}

/** Resource "prefabs". */
export interface PrefabLibrary {
  /** Loaded and resolved. */
  has(id: string): boolean;
  /** TAE7401 unknown, TAE7402 known but not loaded. */
  resolve(id: string): ResolvedPrefab;
}

declare module "@toyart/core" {
  interface ResourceTypes {
    prefabs: PrefabLibrary;
  }
}

/**
 * A {@link PrefabSource} over the Asset registry: loaded documents only (resolution never loads),
 * TAE7401 with did-you-mean over the manifest's Prefab IDs, TAE7402 for a known Prefab that is not
 * loaded (or failed; Level loads report failures through their own leases).
 */
export function registryPrefabSource(assets: AssetRegistry): PrefabSource {
  return {
    document(id: string): Readonly<PrefabDocument> | ToyArtError {
      const document = assets.loadedDocument<PrefabDocument>(id);
      if (document !== undefined && document.type === "prefab") return document;
      if (!assets.has(id) || assets.entry(id)?.type !== "prefab") {
        const candidates = assets.manifest.similar(id).filter((name) => name.startsWith("prefab."));
        return worldErrors.unknownPrefab({ prefab: id, candidates });
      }
      return worldErrors.prefabNotLoaded({ prefab: id });
    },
  };
}

/** Internal: the library of one World (resolution cached until the registry reports a change). */
export function createPrefabLibrary(world: World): PrefabLibrary {
  const cache = new Map<string, ResolvedPrefabInternal>();
  let subscribed = false;
  const resolve = (id: string): ResolvedPrefabInternal => {
    const cached = cache.get(id);
    if (cached !== undefined) return cached;
    const assets = world.resource("assets");
    if (!subscribed) {
      assets.onChange(() => cache.clear());
      subscribed = true;
    }
    const resolved = resolvePrefab(id, {
      registry: world.registry,
      source: registryPrefabSource(assets),
      checkLeaves: false,
    });
    cache.set(id, resolved);
    return resolved;
  };
  return {
    has(id: string): boolean {
      try {
        resolve(id);
        return true;
      } catch {
        return false;
      }
    },
    resolve,
  };
}

/** Resource "prefabs" definition. */
export const PrefabsResource: ResourceDefinition<"prefabs", PrefabLibrary> = defineResource(
  "prefabs",
  {
    doc:
      "Resolved Prefabs by Asset ID (variants, nesting and overrides applied), cached until the Asset registry reports a change.",
    create: (world): PrefabLibrary => createPrefabLibrary(world),
  },
);
