/**
 * The dev live manifest (AST-09, M04 §10.9): the committed manifest merged with every Data
 * Document found under the content root, hashed on the fly, so documents need no import run in dev.
 *
 * A document whose bytes equal its committed entry keeps that entry exactly (the importer computed
 * its `deps` and `links` with the Game's Component schemas). A new or edited document gets its
 * references from a schema-free scan: every string in it that is an Asset ID (its own `id`,
 * `formerIds` and `$schema` aside) is a dependency, except IDs its committed entry lists as `links`
 * (see the implementation note in M04 §10.9). Committed document entries whose document is gone are
 * dropped; binary entries stay as committed, with the hash and size of files changed on disk.
 *
 * Deno/Vite side only.
 *
 * @module
 */

import { type AssetId, assetTypeOf, isAssetId } from "../src/asset_id.ts";
import { contentHash } from "../src/content_hash.ts";
import type { AssetManifestDocument, AssetManifestEntry } from "../src/manifest/manifest_format.ts";
import { MANIFEST_FILE_PATTERN } from "../src/manifest/manifest_rules.ts";
import { isDocumentAssetType } from "../src/registry/document_loader.ts";
import { isDocumentCandidate, joinPath, MANIFEST_FILE } from "./content_paths.ts";

/** One Data Document found under the content root. */
export interface LiveDocument {
  readonly id: AssetId;
  /** Relative to the content root, "/" separators. */
  readonly file: string;
  readonly hash: string;
  readonly size: number;
  readonly text: string;
  /** Former IDs (`formerIds`), sorted. */
  readonly formerIds: readonly AssetId[];
  /** Asset IDs referenced anywhere in the document (schema-free scan), sorted. */
  readonly references: readonly AssetId[];
}

/** An empty manifest. */
export function emptyManifest(): AssetManifestDocument {
  return { type: "assetManifest", formatVersion: 1, importer: 0, assets: {} };
}

/** The committed `assets.manifest.json` under `rootDir` (an empty manifest when absent). */
export async function readCommittedManifest(rootDir: string): Promise<AssetManifestDocument> {
  try {
    return JSON.parse(await Deno.readTextFile(joinPath(rootDir, MANIFEST_FILE)));
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return emptyManifest();
    throw error;
  }
}

/** Every Asset ID string inside `value` except the envelope's own `id`, `formerIds` and `$schema`. */
export function documentReferences(value: unknown): readonly AssetId[] {
  const found = new Set<AssetId>();
  const stack: unknown[] = [];
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    for (const [key, item] of Object.entries(value)) {
      if (key !== "id" && key !== "formerIds" && key !== "$schema") stack.push(item);
    }
  } else {
    stack.push(value);
  }
  while (stack.length > 0) {
    const item = stack.pop();
    if (typeof item === "string") {
      if (isAssetId(item)) found.add(item);
    } else if (Array.isArray(item)) {
      stack.push(...item);
    } else if (typeof item === "object" && item !== null) {
      stack.push(...Object.values(item));
    }
  }
  const own = (value as { id?: unknown } | null)?.id;
  if (typeof own === "string") found.delete(own);
  return [...found].sort();
}

/**
 * Read one candidate file as a Data Document. Returns null for JSON that is not an Asset document.
 * A document without a valid `id` keeps the file's previously known ID (`knownId`, the committed
 * manifest's): unparseable text (an edit in progress), so the client reloads it and reports the
 * syntax error, and an old format version that has no `id` yet (a Level v1, whose ID the importer
 * derived through its migration). Without a known ID it is skipped.
 */
export async function readLiveDocument(
  file: string,
  bytes: Uint8Array,
  knownId: AssetId | undefined,
): Promise<LiveDocument | null> {
  const text = new TextDecoder().decode(bytes);
  let value: unknown;
  try {
    value = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    value = undefined;
  }
  const record = typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
  const declared = typeof record?.id === "string" && isAssetId(record.id) ? record.id : undefined;
  const id = declared ?? knownId;
  if (id === undefined) return null;
  const type = assetTypeOf(id);
  if (type === null || !isDocumentAssetType(type)) return null;
  const formerIds = Array.isArray(record?.formerIds)
    ? (record.formerIds as unknown[]).filter((item): item is string =>
      typeof item === "string" && isAssetId(item)
    ).sort()
    : [];
  return {
    id,
    file,
    hash: await contentHash(bytes),
    size: bytes.byteLength,
    text,
    formerIds,
    references: record === null ? [] : documentReferences(record),
  };
}

/** Every document candidate under `rootDir` (relative paths, sorted); `skipped` collects unusable names. */
export async function listDocumentFiles(
  rootDir: string,
  skipped: string[] = [],
): Promise<string[]> {
  const files: string[] = [];
  const walk = async (dir: string, prefix: string): Promise<void> => {
    for await (const entry of Deno.readDir(dir)) {
      const relative = `${prefix}${entry.name}`;
      if (entry.isDirectory) {
        if (isDocumentCandidate(`${relative}/x.json`)) {
          await walk(joinPath(dir, entry.name), `${relative}/`);
        }
      } else if (entry.isFile && isDocumentCandidate(relative)) {
        if (MANIFEST_FILE_PATTERN.test(relative)) files.push(relative);
        else skipped.push(relative);
      }
    }
  };
  await walk(rootDir, "");
  return files.sort();
}

/** Scan `rootDir` for documents; `knownIds` maps files to the IDs they had (for unparseable edits). */
export async function scanLiveDocuments(
  rootDir: string,
  knownIds: ReadonlyMap<string, AssetId> = new Map(),
  skipped: string[] = [],
): Promise<LiveDocument[]> {
  const documents: LiveDocument[] = [];
  for (const file of await listDocumentFiles(rootDir, skipped)) {
    const bytes = await Deno.readFile(joinPath(rootDir, file));
    const document = await readLiveDocument(file, bytes, knownIds.get(file));
    if (document !== null) documents.push(document);
  }
  return documents;
}

/** The manifest entry of a live document (`committed` = its committed entry, if any). */
function liveEntry(
  document: LiveDocument,
  committed: AssetManifestEntry | undefined,
): AssetManifestEntry {
  if (
    committed !== undefined && committed.hash === document.hash && committed.file === document.file
  ) {
    return committed;
  }
  const committedLinks = new Set(committed?.links ?? []);
  const deps = document.references.filter((id) => !committedLinks.has(id));
  const links = document.references.filter((id) => committedLinks.has(id));
  return {
    type: assetTypeOf(document.id) ?? "data",
    file: document.file,
    hash: document.hash,
    size: document.size,
    deps,
    ...(links.length > 0 ? { links } : {}),
    ...(document.formerIds.length > 0 ? { aliases: document.formerIds } : {}),
  };
}

/**
 * The live manifest: `committed` with every live document merged in (documents win; committed
 * document entries without a live document are dropped) and `binaryHashes` (file -> hash and size of
 * binary files changed on disk) applied. Entries sorted by Asset ID.
 */
export function mergeLiveManifest(
  committed: Readonly<AssetManifestDocument>,
  documents: readonly LiveDocument[],
  binaryHashes: ReadonlyMap<string, { readonly hash: string; readonly size: number }> = new Map(),
): AssetManifestDocument {
  const merged: Record<AssetId, AssetManifestEntry> = {};
  for (const [id, entry] of Object.entries(committed.assets ?? {})) {
    if (isDocumentAssetType(entry.type)) continue;
    const changed = binaryHashes.get(entry.file);
    merged[id] = changed === undefined
      ? entry
      : { ...entry, hash: changed.hash, size: changed.size };
  }
  for (const document of documents) {
    const previous = Object.hasOwn(committed.assets ?? {}, document.id)
      ? committed.assets[document.id]
      : undefined;
    merged[document.id] = liveEntry(document, previous);
  }
  const assets: Record<AssetId, AssetManifestEntry> = {};
  for (const id of Object.keys(merged).sort()) assets[id] = merged[id];
  const { $schema: _schema, ...envelope } = committed;
  return { ...envelope, type: "assetManifest", formatVersion: 1, assets };
}
