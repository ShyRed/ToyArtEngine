/**
 * Preparing a Level document request (M04 §6.5 "Resolve", §6.6): the Level document (by Asset ID
 * or given), a lease on it and on every transitive dependency (AST-10: the previous Level's lease
 * is released only after the next one is acquired, so shared Assets never unload), and the
 * resolved Level. Two paths: `prepareLevelNow` succeeds synchronously when every document is
 * loaded and every dependency is ready or failed (so a cut to a loaded Level never holds Ticks);
 * `prepareLevelAsync` loads first, with progress (AST-12). Internal module.
 *
 * @module
 */

import {
  type AssetHandle,
  type AssetRegistry,
  loadDocument,
  type LoadProgress,
} from "@toyart/assets";
import { type ToyArtError, type World } from "@toyart/core";
import { isRecord } from "../entities/document_data.ts";
import type { PrefabDocument } from "../prefabs/prefab_document.ts";
import { registryPrefabSource } from "../prefabs/prefab_library.ts";
import type { PrefabSource } from "../prefabs/resolve_prefab.ts";
import { worldErrors } from "../world_errors.ts";
import { documentAssetReferences } from "./level_dependencies.ts";
import type { LevelDocument } from "./level_document.ts";
import { levelFormat } from "./level_format.ts";
import { type LevelResolution, resolveLevel } from "./resolve_level.ts";

/** Counted references a Level holds while it is current. */
export interface LevelLease {
  readonly ids: readonly string[];
  readonly failed: readonly string[];
  release(): void;
}

/** A request ready to switch to. */
export interface PreparedLevel {
  readonly resolution: LevelResolution;
  readonly lease: LevelLease;
  /** The document as loaded (before Component migrations): hot reload re-resolves it. */
  readonly source: Readonly<LevelDocument>;
}

/** The Level document a source names: an Asset ID, or a document given as a value. */
export type LevelDocumentSource = string | Readonly<LevelDocument>;

/** The Asset registry of a World (the world Plugin depends on the assets Plugin). */
function assetsOf(world: World): AssetRegistry {
  return world.resource("assets");
}

/** TAE7302 for an Asset ID the manifest does not know as a Level. */
function checkKnownLevel(assets: AssetRegistry, id: string): void {
  if (assets.has(id) && assets.entry(id)?.type === "level") return;
  const candidates = assets.manifest.similar(id).filter((name) => name.startsWith("level."));
  throw worldErrors.unknownLevel({ level: id, candidates });
}

/** A document given as a value, loaded like a file (normalize, migrate, validate: D2, D16). */
export function loadGivenLevel(world: World, document: unknown): Readonly<LevelDocument> {
  if (isRecord(document) && Array.isArray(document.entities)) {
    const missing = document.entities.filter((entry) => isRecord(entry) && entry.id === undefined);
    // Entry ids are required from format v2 on (v1 documents get them from the migration).
    if (missing.length > 0 && Number(document.formatVersion) >= 2) {
      throw worldErrors.levelEntityWithoutId({
        level: String(document.name ?? document.id ?? "?"),
        count: missing.length,
      });
    }
  }
  return loadDocument(levelFormat, document, { registry: world.registry });
}

/** Everything a source needs loaded: the Level itself (by ID) and its transitive dependencies. */
function leaseIds(world: World, source: LevelDocumentSource): string[] {
  const assets = assetsOf(world);
  if (typeof source === "string") {
    checkKnownLevel(assets, source);
    return [source, ...assets.dependencies(source, { transitive: true })];
  }
  const direct = documentAssetReferences(source.entities, world.registry).deps;
  const all = new Set<string>(direct);
  for (const id of direct) {
    for (const dep of assets.dependencies(id, { transitive: true })) all.add(dep);
  }
  return [...all].sort();
}

/** A lease over handles acquired one by one. */
function leaseOf(handles: readonly AssetHandle[]): LevelLease {
  let released = false;
  return {
    ids: handles.map((handle) => handle.id),
    failed: handles.filter((handle) => handle.status === "failed").map((handle) => handle.id),
    release(): void {
      if (released) return;
      released = true;
      for (const handle of handles) handle.release();
    },
  };
}

/** The error of a failed Asset (a short-lived acquire), or undefined. */
function errorOf(assets: AssetRegistry, id: string): ToyArtError | undefined {
  const handle = assets.acquire(id);
  try {
    return handle.status === "failed" ? handle.error : undefined;
  } finally {
    handle.release();
  }
}

/** Prefabs from the registry: loaded documents, else the failure that makes a placeholder. */
function leasePrefabSource(assets: AssetRegistry): PrefabSource {
  const fallback = registryPrefabSource(assets);
  return {
    document(id: string): Readonly<PrefabDocument> | ToyArtError {
      const found = fallback.document(id);
      if (!(found instanceof Error) || found.code !== "TAE7402") return found;
      return errorOf(assets, id) ?? found;
    },
  };
}

/** Resolve a loaded document while holding `lease`; releases the lease when resolution throws. */
function resolveWith(
  world: World,
  document: Readonly<LevelDocument>,
  lease: LevelLease,
): PreparedLevel {
  try {
    const resolution = resolveLevel(document, {
      registry: world.registry,
      prefabs: leasePrefabSource(assetsOf(world)),
      levelScripts: world.resource("levelScripts"),
      dependencies: lease.ids.filter((id) => id !== document.id),
    });
    return { resolution, lease, source: document };
  } catch (error) {
    lease.release();
    throw error;
  }
}

/** The loaded Level document of an ID (its load error when it failed). */
function loadedLevel(
  assets: AssetRegistry,
  id: string,
  lease: LevelLease,
): Readonly<LevelDocument> {
  const document = assets.loadedDocument<LevelDocument>(id);
  if (document !== undefined) return document;
  const error = errorOf(assets, id);
  lease.release();
  throw error ?? worldErrors.unknownLevel({ level: id, candidates: [] });
}

/**
 * Prepare now when nothing is still loading (every document loaded, every dependency ready or
 * failed); null otherwise (nothing stays acquired). Throws validation and resolution errors.
 */
export function prepareLevelNow(world: World, source: LevelDocumentSource): PreparedLevel | null {
  const assets = assetsOf(world);
  const ids = leaseIds(world, source);
  const handles = ids.map((id) => assets.acquire(id));
  if (handles.some((handle) => handle.status === "loading")) {
    for (const handle of handles) handle.release();
    return null;
  }
  const lease = leaseOf(handles);
  const document = typeof source === "string" ? loadedLevel(assets, source, lease) : source;
  return resolveWith(world, document, lease);
}

/** Load the document and every dependency (progress reported), then prepare. */
export async function prepareLevelAsync(
  world: World,
  source: LevelDocumentSource,
  onProgress?: (progress: LoadProgress) => void,
): Promise<PreparedLevel> {
  const assets = assetsOf(world);
  const ids = leaseIds(world, source);
  const group = await assets.preload(ids, onProgress === undefined ? {} : { onProgress });
  let released = false;
  const lease: LevelLease = {
    ids: group.ids,
    failed: group.failed,
    release(): void {
      if (released) return;
      released = true;
      group.release();
    },
  };
  const document = typeof source === "string" ? loadedLevel(assets, source, lease) : source;
  return resolveWith(world, document, lease);
}
