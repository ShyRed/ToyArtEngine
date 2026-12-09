/**
 * The identity of a Texture Bake spec (M21 §11.2): `bakeCacheKey` without size and backend, so
 * specs that bake the same pixels (defaults filled in) share one key, one material entry and one
 * texture.
 *
 * @module
 */

import { bakeCacheKey, type TextureBakeSpec } from "@toyart/procgen";

/** `bake:<recipe>@<version>:<seed>:<params>:<tileM>m` with every default filled in. */
export function bakeSpecKey(spec: TextureBakeSpec): string {
  const full = bakeCacheKey(spec, 1, "webgpu");
  return full.slice(0, full.length - ":1px:webgpu".length);
}
