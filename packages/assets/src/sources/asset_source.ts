/**
 * Where Asset bytes come from (M04 §10.4): the source interface and the browser/HTTP source.
 *
 * @module
 */

import { assetsErrors } from "../assets_errors.ts";
import { MANIFEST_FILE_PATTERN } from "../manifest/manifest_format.ts";

/** Where bytes come from. */
export interface AssetSource {
  fetch(file: string): Promise<ArrayBuffer>;
  readonly description: string;
}

/** Internal: TAE7011 unless `file` matches the manifest file pattern (inside the content root). */
export function checkManifestFile(file: string, root: string): void {
  if (typeof file !== "string" || !MANIFEST_FILE_PATTERN.test(file)) {
    throw assetsErrors.invalidManifest({ file: root, count: 1 }, [{
      path: "file",
      message: `"${
        String(file)
      }" is outside the content root (absolute path, "..", a scheme or upper case)`,
    }]);
  }
}

/** Browser/Vite: fetch(baseUrl + file). Rejects a `file` that fails the manifest file pattern (TAE7011). */
export function httpAssetSource(baseUrl: string): AssetSource {
  const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  return {
    description: `http ${base}`,
    async fetch(file: string): Promise<ArrayBuffer> {
      checkManifestFile(file, base);
      const response = await fetch(`${base}${file}`);
      if (!response.ok) {
        await response.body?.cancel();
        throw assetsErrors.assetLoadFailed({ id: file, file, cause: `HTTP ${response.status}` });
      }
      return await response.arrayBuffer();
    },
  };
}
