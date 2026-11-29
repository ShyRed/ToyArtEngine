/**
 * Loading the Asset Manifest (M04 §10.3, §10.7): it goes through the same document path as every
 * Data Document (`assetManifestFormat`, 16 MiB byte limit), and its problems are reported as one
 * TAE7011 listing every problem.
 *
 * Internal module.
 *
 * @module
 */

import { isToyArtError } from "@toyart/core";
import { assetsErrors } from "../assets_errors.ts";
import { DEFAULT_DOCUMENT_LIMITS, type DocumentLimits } from "../documents/document_limits.ts";
import { loadDocument } from "../documents/load_document.ts";
import { MANIFEST_MAX_BYTES, parseDocumentBytes } from "../registry/document_loader.ts";
import { type AssetManifestDocument, assetManifestFormat } from "./manifest_format.ts";

/** Document limits of manifests: the defaults with the 16 MiB byte limit. */
const MANIFEST_LIMITS: DocumentLimits = Object.freeze({
  ...DEFAULT_DOCUMENT_LIMITS,
  maxBytes: MANIFEST_MAX_BYTES,
});

/**
 * A raw manifest value -> the validated, frozen manifest. Throws TAE7011 listing every problem of a
 * manifest that fails validation (other errors, such as TAE7202 for a newer format, pass through).
 */
export function readManifestDocument(raw: unknown, file: string): Readonly<AssetManifestDocument> {
  try {
    return loadDocument(assetManifestFormat, raw, {
      registry: null,
      file,
      checkLeaves: false,
      limits: MANIFEST_LIMITS,
    });
  } catch (error) {
    if (isToyArtError(error, "TAE7201") || isToyArtError(error, "TAE7205")) {
      const problems = error.problems.length > 0
        ? error.problems
        : [{ path: "", message: error.what }];
      throw assetsErrors.invalidManifest({ file, count: problems.length }, problems);
    }
    throw error;
  }
}

/** Manifest file bytes -> the validated manifest (TAE7210 above 16 MiB, TAE7003 for bad JSON, TAE7011). */
export function parseManifestBytes(
  bytes: ArrayBuffer | Uint8Array,
  file: string,
): Readonly<AssetManifestDocument> {
  const raw = parseDocumentBytes(bytes, { id: "assetManifest", file }, MANIFEST_MAX_BYTES);
  return readManifestDocument(raw, file);
}
