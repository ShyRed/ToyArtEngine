// Vendored from @gltf-transform/functions 4.5.1 (MIT, see LICENSE.md): the five geometry transforms
// the importer uses (M04 §11.3). Imports only @gltf-transform/core and @gltf-transform/extensions.

/**
 * The vendored gltf-transform transforms: `dedup`, `prune`, `reorder`, `quantize`, `meshopt`.
 *
 * @module
 */

export { dedup } from "./dedup.ts";
export type { DedupOptions } from "./dedup.ts";
export { prune } from "./prune.ts";
export type { PruneOptions } from "./prune.ts";
export { reorder } from "./reorder.ts";
export type { ReorderOptions } from "./reorder.ts";
export { quantize } from "./quantize.ts";
export type { QuantizeOptions } from "./quantize.ts";
export { meshopt } from "./meshopt.ts";
export type { MeshoptOptions } from "./meshopt.ts";
