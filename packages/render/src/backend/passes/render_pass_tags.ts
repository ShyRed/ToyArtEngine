/**
 * `tagRenderPass(object, tag)` (PERF-17, M24 contract §4.1, §4.2): marks an object's draws as
 * belonging to a pass. Outline hulls, Impostor cards, Grass Field meshes and decal meshes are
 * tagged where they are created; the pass counter reads the tag for every draw.
 *
 * Three-free at run time: the object is only typed as a three.js `Object3D`.
 *
 * @module
 */

import type { RenderPassTag } from "../../render_passes.ts";
import type { Object3D } from "../three_types.ts";

/** The `userData` key that holds an object's pass tag. */
export const RENDER_PASS_TAG_KEY = "toyRenderPass";

/** Marks an object's draws as belonging to a pass (outline hulls, Impostor cards, grass, decals). */
export function tagRenderPass(
  object: Object3D,
  pass: "outline" | "impostor" | "grass" | "decal",
): void {
  object.userData[RENDER_PASS_TAG_KEY] = pass;
}

/** The pass tag of an object, or undefined when it has none. */
export function renderPassTagOf(object: Pick<Object3D, "userData">): RenderPassTag | undefined {
  return object.userData[RENDER_PASS_TAG_KEY] as RenderPassTag | undefined;
}
