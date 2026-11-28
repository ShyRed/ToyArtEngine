/**
 * Fetching one Asset's bytes for the registry (M04 §10.5 "Failures"): from the source, or from a
 * document text the dev content channel already delivered; dev builds verify the SHA-256 against
 * the manifest. Every failure becomes TAE7003 `{ id, file, cause }` (a hash mismatch names TAE7007
 * in the cause).
 *
 * Internal module.
 *
 * @module
 */

import { isToyArtError, type ToyArtError } from "@toyart/core";
import { assetsErrors } from "../assets_errors.ts";
import type { AssetId } from "../asset_id.ts";
import { contentHash } from "../content_hash.ts";
import type { AssetManifestEntry } from "../manifest/manifest_format.ts";
import type { AssetSource } from "../sources/asset_source.ts";

/** What {@link fetchAssetBytes} reads. */
export interface FetchContext {
  readonly source: AssetSource | undefined;
  readonly verifyHashes: boolean;
  /** Document texts delivered by the dev content channel, by content hash (consumed when used). */
  readonly documentTexts: Map<string, string>;
}

/**
 * The error a failed load reports: a ToyArtError passes through (TAE7003 from a source is re-issued
 * with the Asset ID), anything else becomes TAE7003 with the message as the cause.
 */
export function loadError(id: AssetId, file: string, cause: unknown): ToyArtError {
  if (isToyArtError(cause)) {
    if (cause.code !== "TAE7003" || cause.details.id === id) return cause;
    return assetsErrors.assetLoadFailed({
      id,
      file,
      cause: String(cause.details.cause ?? cause.what),
    });
  }
  const message = cause instanceof Error ? cause.message : String(cause);
  return assetsErrors.assetLoadFailed({ id, file, cause: message });
}

/** The bytes of `entry` (TAE7003 when there is no source, the fetch fails or the hash differs in dev). */
export async function fetchAssetBytes(
  id: AssetId,
  entry: AssetManifestEntry,
  ctx: FetchContext,
): Promise<ArrayBuffer> {
  const text = ctx.documentTexts.get(entry.hash);
  if (text !== undefined) {
    ctx.documentTexts.delete(entry.hash);
    const encoded = new TextEncoder().encode(text);
    return encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength);
  }
  if (ctx.source === undefined) {
    throw assetsErrors.assetLoadFailed({
      id,
      file: entry.file,
      cause: "no asset source is configured (createGame({ project }) or the assets.source option)",
    });
  }
  let bytes: ArrayBuffer;
  try {
    bytes = await ctx.source.fetch(entry.file);
  } catch (cause) {
    throw loadError(id, entry.file, cause);
  }
  if (ctx.verifyHashes) {
    const actual = await contentHash(bytes);
    if (actual !== entry.hash) {
      const mismatch = assetsErrors.assetHashMismatch({ id, actual, expected: entry.hash });
      throw assetsErrors.assetLoadFailed({
        id,
        file: entry.file,
        cause: `${mismatch.code} ${mismatch.what}`,
      });
    }
  }
  return bytes;
}
