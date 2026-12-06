/**
 * Test support for the registry tests (not shipped API): an in-memory {@link AssetSource} with
 * optional delays, manifest entries with real hashes, and a small `data` document format.
 *
 * @module
 */

import { field } from "@toyart/core";
import type { AssetId, AssetType } from "../asset_id.ts";
import { contentHash } from "../content_hash.ts";
import { defineDocumentFormat, type DocumentFormat } from "../documents/document_format.ts";
import type { AssetManifestDocument, AssetManifestEntry } from "../manifest/manifest_format.ts";
import type { AssetSource } from "../sources/asset_source.ts";
import type { AssetLoader } from "./asset_loader.ts";

/** An in-memory source; `files` may be changed by the test; every fetch is recorded. */
export interface MemorySource extends AssetSource {
  readonly files: Map<string, Uint8Array>;
  readonly fetched: string[];
  /** Milliseconds each fetch waits (default 0). */
  delayMs: number;
}

/** Bytes of a string (UTF-8). */
export function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/** A source over `files` (text or bytes by path). */
export function memorySource(files: Record<string, string | Uint8Array> = {}): MemorySource {
  const map = new Map<string, Uint8Array>();
  for (const [file, content] of Object.entries(files)) {
    map.set(file, typeof content === "string" ? bytesOf(content) : content);
  }
  const source: MemorySource = {
    description: "memory",
    files: map,
    fetched: [],
    delayMs: 0,
    async fetch(file) {
      source.fetched.push(file);
      if (source.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, source.delayMs));
      const bytes = map.get(file);
      if (bytes === undefined) throw new Error(`no file ${file}`);
      return bytes.slice().buffer as ArrayBuffer;
    },
  };
  return source;
}

/** A manifest entry for `content` with its real hash and size. */
export async function entryFor(
  type: AssetType,
  file: string,
  content: string | Uint8Array,
  extra: Partial<AssetManifestEntry> = {},
): Promise<AssetManifestEntry> {
  const bytes = typeof content === "string" ? bytesOf(content) : content;
  return {
    type,
    file,
    hash: await contentHash(bytes),
    size: bytes.byteLength,
    deps: [],
    ...extra,
  };
}

/** A manifest over `entries`. */
export function manifestOf(entries: Record<AssetId, AssetManifestEntry>): AssetManifestDocument {
  return { type: "assetManifest", formatVersion: 4, importer: 1, assets: entries };
}

/** A note document text (format `test.note`). */
export function noteText(id: string, text: string): string {
  return JSON.stringify({ type: "test.note", formatVersion: 1, id, text });
}

/** The `test.note` data format: `{ text }`. */
export const noteFormat: DocumentFormat<{ readonly text: string }> = defineDocumentFormat({
  type: "test.note",
  formatVersion: 1,
  doc: "A test note.",
  assetType: "data",
  fileSuffix: ".note.json",
  fields: { text: field.string({ maxLength: 200 }) },
  migrations: [],
});

/** A loader that records loads and disposals; its values are `{ text, serial }`. */
export interface RecordingLoader extends AssetLoader<{ text: string; serial: number }> {
  readonly loaded: string[];
  readonly disposed: number[];
  /** Throw on the next load with this message. */
  failNext: string | null;
}

/** A recording loader for `type` reporting `gpuBytes` per load. */
export function recordingLoader(type: AssetType, gpuBytes = 100): RecordingLoader {
  let serial = 0;
  const loader: RecordingLoader = {
    type,
    loaded: [],
    disposed: [],
    failNext: null,
    load(_entry, bytes, ctx) {
      if (loader.failNext !== null) {
        const message = loader.failNext;
        loader.failNext = null;
        return Promise.reject(new Error(message));
      }
      loader.loaded.push(ctx.id);
      serial += 1;
      return Promise.resolve({
        value: { text: new TextDecoder().decode(bytes), serial },
        gpuBytes,
      });
    },
    dispose(value) {
      loader.disposed.push(value.serial);
    },
  };
  return loader;
}
