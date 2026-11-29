/**
 * In-memory content for the engine's Level tests (not exported): an Asset source over documents
 * with an artificial delay per fetch, the manifest that lists them (real SHA-256 hashes), and small
 * Level documents with a ground, a Player and optional portals and Spawn Points.
 *
 * @module
 */

import {
  type AssetManifestDocument,
  type AssetManifestEntry,
  type AssetOptions,
  assetTypeOf,
  type ContentChange,
} from "../../mod.ts";

/** A mutable in-memory content root. */
export interface MemoryContent {
  /** `createGame({ assets })` options over the documents. */
  readonly assets: AssetOptions;
  /** Milliseconds each fetch waits (default 0: still a macrotask, so loads are never synchronous). */
  delayMs: number;
  /** Files fetched, in order. */
  readonly fetched: string[];
  /**
   * Rewrite a document on "disk" (same Asset ID and file) and return the dev content-change event
   * the content plugin would send for it (with the new text).
   */
  rewrite(document: Readonly<Record<string, unknown>>): Promise<ContentChange>;
}

/** SHA-256 of bytes as the manifest writes it. */
async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);
  return `sha256-${
    Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("")
  }`;
}

/** Dependencies of a document: `$prefab` values and an Animation Graph's `model`. */
function depsOf(document: Readonly<Record<string, unknown>>): string[] {
  const entities = Array.isArray(document.entities) ? document.entities : [];
  const deps = new Set<string>();
  if (typeof document.model === "string") deps.add(document.model);
  for (const entry of entities) {
    if (typeof entry?.$prefab === "string") deps.add(entry.$prefab);
  }
  return [...deps].sort();
}

/**
 * Content serving `documents` (each with its Asset ID in `id`; `{ id, text }` serves that raw text);
 * file `<prefix>-<name>.json`. `extra` manifest entries (meshes: metadata only headless) are added.
 */
export async function memoryContent(
  documents: readonly Readonly<Record<string, unknown>>[],
  extra: Readonly<Record<string, AssetManifestEntry>> = {},
): Promise<MemoryContent> {
  const files = new Map<string, Uint8Array>();
  const assets: Record<string, AssetManifestEntry> = {};
  for (const document of documents) {
    const id = String(document.id);
    const text = typeof document.text === "string" ? document.text : JSON.stringify(document);
    const bytes = new TextEncoder().encode(text);
    const file = `${id.replace(".", "-")}.json`;
    files.set(file, bytes);
    const type = assetTypeOf(id) ?? "data";
    assets[id] = {
      type,
      file,
      hash: await sha256(bytes),
      size: bytes.byteLength,
      deps: depsOf(document),
    };
  }
  const manifest: AssetManifestDocument = {
    type: "assetManifest",
    formatVersion: 1,
    importer: 1,
    assets: { ...assets, ...extra },
  } as AssetManifestDocument;
  const content: MemoryContent = {
    delayMs: 0,
    fetched: [],
    async rewrite(document) {
      const id = String(document.id);
      const text = JSON.stringify(document);
      const bytes = new TextEncoder().encode(text);
      const file = `${id.replace(".", "-")}.json`;
      files.set(file, bytes);
      return { id, file, hash: await sha256(bytes), text };
    },
    assets: {
      manifest,
      verifyHashes: true,
      source: {
        description: "memory",
        async fetch(file: string): Promise<ArrayBuffer> {
          content.fetched.push(file);
          await new Promise((resolve) => setTimeout(resolve, content.delayMs));
          const bytes = files.get(file);
          if (bytes === undefined) throw new Error(`no file ${file}`);
          return bytes.slice().buffer as ArrayBuffer;
        },
      },
    },
  };
  return content;
}

/** A portal entry: a 2 × 2 × 2 m sensor at `x` that sends atSpawnPoint Entities to `target`. */
export function portalEntry(
  id: string,
  x: number,
  portal: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  return {
    id,
    transform: { position: { x, y: 1, z: 0 } },
    collider: {
      shape: { kind: "box", size: { x: 2, y: 2, z: 2 } },
      sensor: true,
      layer: "trigger",
    },
    levelPortal: portal,
  };
}

/**
 * A Level document `level.<name>`: a ground slab, a top-down Player (`player`, atSpawnPoint) at
 * `playerX`, plus `extra` entries (portals, Spawn Points).
 */
export function testLevel(
  name: string,
  playerX: number,
  extra: readonly Readonly<Record<string, unknown>>[] = [],
): Record<string, unknown> {
  return {
    type: "level",
    formatVersion: 2,
    id: `level.${name}`,
    name,
    settings: { perspective: "topDown" },
    componentVersions: {
      atSpawnPoint: 1,
      characterController: 1,
      collider: 1,
      levelPortal: 1,
      playerInput: 1,
      spawnPoint: 1,
      transform: 1,
    },
    entities: [
      {
        id: "ground",
        transform: { position: { x: 0, y: -0.5, z: 0 } },
        collider: { shape: { kind: "box", size: { x: 60, y: 1, z: 20 } } },
      },
      {
        id: "player",
        transform: { position: { x: playerX, y: 0.5, z: 0 } },
        characterController: { movement: { mode: "topDown" } },
        playerInput: {},
        atSpawnPoint: {},
      },
      ...extra,
    ],
  };
}
