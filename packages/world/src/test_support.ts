/**
 * Test support for the world tests (not shipped API, not exported): an in-memory Asset source and
 * manifest over Data Documents (real SHA-256 hashes, `deps` from `$prefab` keys and `base`), and the
 * committed Prefab fixtures of `packages/world/testdata/prefabs/`.
 *
 * @module
 */

import { defineComponent, definePlugin, field, type Plugin } from "@toyart/core";
import {
  type AssetManifestDocument,
  type AssetManifestEntry,
  type AssetOptions,
  type AssetSource,
  assetTypeOf,
} from "@toyart/assets";

/** The §16.4 Component: version 2 renamed speed (v1 default 3) to maxSpeed (default 4). */
export const Mover = defineComponent("worldMover", {
  doc: "Moves the Entity along the ground with the move Axis.",
  version: 2,
  formerNames: ["worldWalker"],
  migrations: [{
    from: 1,
    doc: "speed (m/s) became maxSpeed; the v1 default was 3.",
    moves: { speed: "maxSpeed" },
    defaults: { speed: 3 },
    migrate: ({ speed, ...rest }) => (speed === undefined ? rest : { ...rest, maxSpeed: speed }),
  }],
  fields: { maxSpeed: field.number({ default: 4, min: 0, unit: "m/s" }) },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    worldMover: { maxSpeed: number };
  }
}

/** A Plugin registering {@link Mover}. */
export const moverPlugin: Plugin = definePlugin({
  name: "moverTest",
  doc:
    "Test Plugin: the mover Component of M04 §16.4, named worldMover (the sandbox has its own mover).",
  components: [Mover],
});

/** The fixture Prefabs (`prefab.toy-crate`, `prefab.toy-crate-red`, `prefab.gear`, `prefab.crate-stack`). */
export const PREFAB_FIXTURES: readonly string[] = [
  "toy-crate",
  "toy-crate-red",
  "gear",
  "crate-stack",
];

/** URL of a file under `packages/world/testdata/`. */
export function testdataUrl(path: string): URL {
  return new URL(`../testdata/${path}`, import.meta.url);
}

/** The parsed fixture Prefab documents. */
export async function prefabFixtures(): Promise<Record<string, unknown>[]> {
  return await Promise.all(
    PREFAB_FIXTURES.map(async (name) =>
      JSON.parse(await Deno.readTextFile(testdataUrl(`prefabs/${name}.prefab.json`)))
    ),
  );
}

/** "sha256-<hex>" of `bytes`. */
async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
  return `sha256-${[...digest].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** The `$prefab` keys and `base` of a document (its manifest `deps`). */
function depsOf(document: Readonly<Record<string, unknown>>): string[] {
  const deps = new Set<string>();
  if (typeof document.base === "string") deps.add(document.base);
  const entities = Array.isArray(document.entities) ? document.entities : [];
  for (const entry of entities) {
    if (typeof entry?.$prefab === "string") deps.add(entry.$prefab);
  }
  return [...deps].sort();
}

/** A mutable in-memory content root: documents by Asset ID, plus a delay per fetch. */
export interface MemoryContent {
  readonly source: AssetSource;
  readonly files: Map<string, Uint8Array>;
  /** Milliseconds each fetch waits (default 0). */
  delayMs: number;
  /** Files fetched, in order. */
  readonly fetched: string[];
}

/** An in-memory content root. */
export function memoryContent(): MemoryContent {
  const content: MemoryContent = {
    files: new Map(),
    delayMs: 0,
    fetched: [],
    source: {
      description: "memory",
      async fetch(file: string): Promise<ArrayBuffer> {
        content.fetched.push(file);
        if (content.delayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, content.delayMs));
        }
        const bytes = content.files.get(file);
        if (bytes === undefined) throw new Error(`no file ${file}`);
        return bytes.slice().buffer as ArrayBuffer;
      },
    },
  };
  return content;
}

/**
 * Writes `documents` into `content` (file `<id>.json`, any text when given as a string) and returns
 * a manifest listing them. Extra raw entries (e.g. an unknown-format mesh) may be added.
 */
export async function manifestFor(
  content: MemoryContent,
  documents:
    readonly (Readonly<Record<string, unknown>> | { readonly id: string; readonly text: string })[],
  extra: Readonly<Record<string, AssetManifestEntry>> = {},
): Promise<AssetManifestDocument> {
  const assets: Record<string, AssetManifestEntry> = {};
  for (const document of documents) {
    const id = String(document.id);
    const text = typeof document.text === "string" ? document.text : JSON.stringify(document);
    const bytes = new TextEncoder().encode(text);
    const file = `${id.replace(".", "-")}.json`;
    content.files.set(file, bytes);
    const type = assetTypeOf(id) ?? "data";
    const parsed = typeof document.text === "string" ? safeParse(document.text) : document;
    assets[id] = {
      type,
      file,
      hash: await sha256(bytes),
      size: bytes.byteLength,
      deps: depsOf(parsed),
    };
  }
  return { type: "assetManifest", formatVersion: 3, importer: 1, assets: { ...assets, ...extra } };
}

/** JSON.parse, or {} for text that is not JSON. */
function safeParse(text: string): Readonly<Record<string, unknown>> {
  try {
    const value = JSON.parse(text);
    return typeof value === "object" && value !== null ? value : {};
  } catch {
    return {};
  }
}

/** `createGame({ assets })` options over in-memory documents. */
export async function memoryAssets(
  documents:
    readonly (Readonly<Record<string, unknown>> | { readonly id: string; readonly text: string })[],
  content: MemoryContent = memoryContent(),
): Promise<AssetOptions & { readonly content: MemoryContent }> {
  const manifest = await manifestFor(content, documents);
  return { manifest, source: content.source, verifyHashes: true, content };
}
