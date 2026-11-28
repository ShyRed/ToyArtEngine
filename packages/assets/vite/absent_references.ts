/**
 * Dev warnings for references to absent Assets (M04 §10.3): the dev content plugin keeps a `deps`
 * or `links` entry that names an ID the live manifest lacks (the importer would fail), and only
 * warns with TAE7001 and did-you-mean candidates. Deno/Vite side only.
 *
 * @module
 */

import { didYouMean } from "@toyart/core";
import { assetsErrors } from "../src/assets_errors.ts";
import type { AssetManifestDocument } from "../src/manifest/manifest_format.ts";

/** One reference from a document entry to an Asset the manifest does not list. */
export interface AbsentReference {
  /** The referencing document's content-relative file. */
  readonly file: string;
  /** The absent Asset ID. */
  readonly id: string;
  /** The TAE7001 warning text (with did-you-mean candidates). */
  readonly message: string;
}

/** Every `deps`/`links` ID of `manifest` that names neither an entry nor an alias, in entry order. */
export function absentReferences(manifest: Readonly<AssetManifestDocument>): AbsentReference[] {
  const assets = manifest.assets ?? {};
  const known = new Set(Object.keys(assets));
  for (const entry of Object.values(assets)) {
    for (const alias of entry.aliases ?? []) known.add(alias);
  }
  const candidates = [...known];
  const out: AbsentReference[] = [];
  for (const entry of Object.values(assets)) {
    for (const id of new Set([...entry.deps, ...(entry.links ?? [])])) {
      if (known.has(id)) continue;
      const error = assetsErrors.unknownAssetId({ id, candidates: didYouMean(id, candidates) });
      out.push({
        file: entry.file,
        id,
        message: `${error.code} in "${entry.file}": ${error.what}`,
      });
    }
  }
  return out;
}
