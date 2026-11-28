/**
 * Types for the part of three.js 0.187 (`three/webgpu`, including its `TSL` namespace) that the
 * render backend uses, re-exported from the split files (M03 contract §2):
 *
 * - `three_types_core.ts`: math, scene graph, geometry, lights, renderer, the module
 * - `three_types_materials.ts`: materials, TSL nodes, the lighting model
 * - `three_types_post.ts`: the post pipeline
 *
 * Everything here is type-only: importing it never loads three.js (invariant 8).
 *
 * @module
 */

export type * from "./three_types_core.ts";
export type * from "./three_types_materials.ts";
export type * from "./three_types_post.ts";
