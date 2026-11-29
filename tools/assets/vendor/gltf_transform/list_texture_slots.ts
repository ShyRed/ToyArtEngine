// deno-lint-ignore-file
// Vendored from @gltf-transform/functions 4.5.1, src/list-texture-slots.ts (MIT, Copyright (c) 2024 Don McCurdy;
// see LICENSE.md in this folder). Ported to Deno imports without behaviour changes unless a "Port note"
// says otherwise; imports only @gltf-transform/core and @gltf-transform/extensions (never
// ndarray-pixels, ndarray or sharp). M04 contract §11.3; exempt from the ~300-line rule (DEV-06).

import { Document, type Texture } from "@gltf-transform/core";

/**
 * Returns names of all texture slots using the given texture.
 *
 * Example:
 *
 * ```js
 * const slots = listTextureSlots(texture);
 * // → ['occlusionTexture', 'metallicRoughnessTexture']
 * ```
 */
export function listTextureSlots(texture: Texture): string[] {
  const document = Document.fromGraph(texture.getGraph())!;
  const root = document.getRoot();
  const slots = texture
    .getGraph()
    .listParentEdges(texture)
    .filter((edge) => edge.getParent() !== root)
    .map((edge) => edge.getName());
  return Array.from(new Set(slots));
}
