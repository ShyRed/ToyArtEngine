/**
 * The build half of the Vite content plugin (M04 §10.9, D15): the committed manifest and every file
 * it lists, to be emitted under `dist/<base>`. Never `source/` or sidecars. A listed file that is
 * missing or whose SHA-256 differs from the manifest fails the build (TAE7105: run the import), so
 * every file the shipped manifest lists exists in `dist/` with its hash.
 *
 * Deno/Vite side only.
 *
 * @module
 */

import { assetsErrors } from "../src/assets_errors.ts";
import { contentHash } from "../src/content_hash.ts";
import type { AssetManifestDocument } from "../src/manifest/manifest_format.ts";
import { MANIFEST_FILE_PATTERN } from "../src/manifest/manifest_rules.ts";
import { isNeverServed, joinPath, MANIFEST_FILE } from "./content_paths.ts";

/** One file to emit, relative to the content root. */
export interface BuildContentFile {
  readonly file: string;
  readonly source: Uint8Array;
}

/**
 * The files to emit for the content root `rootDir`: `assets.manifest.json` (committed bytes) first,
 * then every listed file sorted by path. Empty when the root has no manifest.
 */
export async function collectBuildContent(rootDir: string): Promise<readonly BuildContentFile[]> {
  let manifestBytes: Uint8Array;
  try {
    manifestBytes = await Deno.readFile(joinPath(rootDir, MANIFEST_FILE));
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return [];
    throw error;
  }
  const manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as AssetManifestDocument;
  const entries = Object.values(manifest.assets ?? {});
  const badFiles = entries.filter((entry) =>
    !MANIFEST_FILE_PATTERN.test(entry.file) || isNeverServed(entry.file)
  );
  if (badFiles.length > 0) {
    throw assetsErrors.invalidManifest(
      { file: joinPath(rootDir, MANIFEST_FILE), count: badFiles.length },
      badFiles.map((entry) => ({ path: entry.file, message: "may not be shipped" })),
    );
  }
  const files: BuildContentFile[] = [{ file: MANIFEST_FILE, source: manifestBytes }];
  const stale: string[] = [];
  for (const entry of [...entries].sort((a, b) => (a.file < b.file ? -1 : 1))) {
    let source: Uint8Array;
    try {
      source = await Deno.readFile(joinPath(rootDir, entry.file));
    } catch {
      stale.push(`${entry.file} (missing)`);
      continue;
    }
    if (await contentHash(source) !== entry.hash) stale.push(`${entry.file} (hash differs)`);
    files.push({ file: entry.file, source });
  }
  if (stale.length > 0) throw assetsErrors.importOutOfDate({ count: stale.length, files: stale });
  return files;
}
