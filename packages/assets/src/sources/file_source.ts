/**
 * The Deno file source (M04 §10.4): tests, tools and headless Games. Never in a browser bundle path
 * (exported from `@toyart/assets` only, never from `@toyart/engine`).
 *
 * @module
 */

import { assetsErrors } from "../assets_errors.ts";
import { type AssetSource, checkManifestFile } from "./asset_source.ts";

/** Deno (tests, tools, headless Games): Deno.readFile(new URL(file, rootUrl)), same file pattern check, and the resolved URL must stay under rootUrl. */
export function fileAssetSource(rootUrl: string | URL): AssetSource {
  const root = new URL(rootUrl);
  if (!root.pathname.endsWith("/")) root.pathname += "/";
  return {
    description: `file ${root.href}`,
    async fetch(file: string): Promise<ArrayBuffer> {
      checkManifestFile(file, root.href);
      const url = new URL(file, root);
      if (!url.href.startsWith(root.href)) {
        throw assetsErrors.invalidManifest({ file: root.href, count: 1 }, [{
          path: "file",
          message: `"${file}" resolves outside the content root`,
        }]);
      }
      try {
        const bytes = await Deno.readFile(url);
        return bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength,
        ) as ArrayBuffer;
      } catch (error) {
        throw assetsErrors.assetLoadFailed({
          id: file,
          file,
          cause: String((error as Error)?.message ?? error),
        });
      }
    },
  };
}
