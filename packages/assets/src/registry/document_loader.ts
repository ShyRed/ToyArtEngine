/**
 * The built-in document loader (AST-07, M04 §10.7): `level`, `prefab`, `animationGraph` and `data`
 * entries load through it, and so does the manifest itself. Fetched bytes -> byte limit
 * (`DocumentLimits.maxBytes`, TAE7210) -> UTF-8 + `JSON.parse` (TAE7003 with line and column on a
 * syntax error) -> the format named by the envelope (TAE7012) -> `loadDocument` (normalize with
 * limits, migrate, leaf diff in dev, validate, deep-freeze).
 *
 * @module
 */

import type { RegistryView } from "@toyart/core";
import { assetsErrors } from "../assets_errors.ts";
import type { AssetType } from "../asset_id.ts";
import { DEFAULT_DOCUMENT_LIMITS, type DocumentLimits } from "../documents/document_limits.ts";
import type { DocumentEnvelope } from "../documents/envelope.ts";
import { readEnvelope } from "../documents/envelope.ts";
import type { DocumentFormatRegistry } from "../documents/format_registry.ts";
import { loadDocument } from "../documents/load_document.ts";
import type { AssetLoader } from "./asset_loader.ts";

/** The asset types whose files are Data Documents. */
export const DOCUMENT_ASSET_TYPES: readonly AssetType[] = Object.freeze([
  "level",
  "prefab",
  "animationGraph",
  "data",
  "dataTable",
  "recipe",
  "dialogue",
  "worldTransformation",
]);

/** True for the asset types the document loader reads. */
export function isDocumentAssetType(type: AssetType): boolean {
  return DOCUMENT_ASSET_TYPES.includes(type);
}

/** Byte limit of the Asset Manifest (§3.3: documents 8 MiB by default, manifests 16 MiB). */
export const MANIFEST_MAX_BYTES = 16 * 1024 * 1024;

/** Line and column (1-based) of a UTF-16 offset in `text`. */
function lineAndColumn(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
      lineStart = i + 1;
    }
  }
  return { line, column: offset - lineStart + 1 };
}

/** The TAE7003 cause of a JSON syntax error: the parser's message plus line and column when known. */
function syntaxErrorCause(text: string, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const position = /position (\d+)/.exec(message);
  if (position === null) return `invalid JSON: ${message}`;
  const { line, column } = lineAndColumn(text, Number(position[1]));
  return `invalid JSON at line ${line}, column ${column}: ${message}`;
}

/**
 * Bytes of a document file -> its JSON value: TAE7210 when longer than `maxBytes` (checked before
 * decoding), TAE7003 for bytes that are not UTF-8 or not JSON (line and column in the cause).
 */
export function parseDocumentBytes(
  bytes: ArrayBuffer | Uint8Array,
  at: { readonly id: string; readonly file: string },
  maxBytes: number,
): unknown {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (view.byteLength > maxBytes) {
    throw assetsErrors.documentLimitExceeded({
      file: at.file,
      limit: "maxBytes",
      value: view.byteLength,
      path: "",
    });
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(view);
  } catch {
    throw assetsErrors.assetLoadFailed({ ...at, cause: "the file is not UTF-8 text" });
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // a byte-order mark
  try {
    return JSON.parse(text);
  } catch (error) {
    throw assetsErrors.assetLoadFailed({ ...at, cause: syntaxErrorCause(text, error) });
  }
}

/** What the document loader reads from the registry. */
export interface DocumentLoaderOptions {
  readonly formats: DocumentFormatRegistry;
  /** The Game's Component registry (null outside a Game: pure tools and tests). */
  componentRegistry(): RegistryView | null;
  /** Run the migration leaf diff (dev builds and tests). */
  readonly checkLeaves: boolean;
  readonly limits?: DocumentLimits;
}

/**
 * Internal: the document loader for one document asset type. The envelope's `type` picks the
 * registered format (TAE7012); the format must read that asset type (TAE7005), and the document's
 * `id` must be the manifest's Asset ID (TAE7201).
 */
export function createDocumentLoader(
  type: AssetType,
  options: DocumentLoaderOptions,
): AssetLoader<DocumentEnvelope> {
  const limits = options.limits ?? DEFAULT_DOCUMENT_LIMITS;
  return {
    type,
    load(entry, bytes, ctx) {
      const raw = parseDocumentBytes(bytes, { id: ctx.id, file: entry.file }, limits.maxBytes);
      const envelope = readEnvelope(raw, entry.file);
      const format = options.formats.get(envelope.type);
      if (format.assetType !== entry.type) {
        throw assetsErrors.assetTypeMismatch({
          site: `Manifest entry "${ctx.id}" (${entry.file})`,
          expected: entry.type,
          id: ctx.id,
          actual: format.assetType ?? `"${format.type}" document (not an Asset format)`,
        });
      }
      const document = loadDocument(format, raw, {
        registry: options.componentRegistry(),
        file: entry.file,
        checkLeaves: options.checkLeaves,
        limits,
      });
      if (document.id !== ctx.id) {
        throw assetsErrors.invalidDocument({
          file: entry.file,
          type: format.type,
          formatVersion: format.formatVersion,
          assetId: ctx.id,
          count: 1,
        }, [{
          path: "id",
          message: `expected "${ctx.id}" (the manifest's Asset ID), found ${
            JSON.stringify(document.id ?? null)
          }`,
        }]);
      }
      return Promise.resolve({ value: document, gpuBytes: 0 });
    },
    dispose() {
      // Documents are plain frozen values: nothing to free.
    },
  };
}
