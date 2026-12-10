/**
 * `tagRenderPass(object, tag)` (PERF-17, M24 contract §4.1, §4.2): marks an object's draws as
 * belonging to a pass. Outline hulls, Impostor cards, Grass Field meshes and decal meshes are
 * tagged where they are created; the pass counter reads the tag for every draw.
 *
 * Three-free at run time: the object is only typed as a three.js `Object3D`.
 *
 * @module
 */

import type { RenderPassName, RenderPassTag } from "../../render_passes.ts";
import type { Object3D } from "../three_types.ts";

/** The `userData` key that holds an object's pass tag. */
export const RENDER_PASS_TAG_KEY = "toyRenderPass";

/** The `userData` key that holds a scene's render kind (M24 §4.2: `userData.toyRenderKind`). */
export const RENDER_KIND_KEY = "toyRenderKind";

/**
 * Marks an object's draws as belonging to a pass (outline hulls, Impostor cards, grass, decals).
 * An object without `userData` (a test stand-in) is left alone.
 */
export function tagRenderPass(
  object: Object3D,
  pass: "outline" | "impostor" | "grass" | "decal",
): void {
  const userData = object.userData as Record<string, unknown> | undefined;
  if (userData !== undefined) userData[RENDER_PASS_TAG_KEY] = pass;
}

/** The pass tag of an object, or undefined when it has none. */
export function renderPassTagOf(object: Pick<Object3D, "userData">): RenderPassTag | undefined {
  return (object.userData as Record<string, unknown> | undefined)?.[RENDER_PASS_TAG_KEY] as
    | RenderPassTag
    | undefined;
}

/**
 * Marks the render calls of `scene` (a scene or a `QuadMesh` drawn as one) as a render kind:
 * draws in it without a tag count to that pass (M24 §4.2 step 3). A stand-in without `userData`
 * is left alone.
 */
export function markRenderKind(
  scene: Pick<Object3D, "userData">,
  kind: Exclude<RenderPassName, RenderPassTag>,
): void {
  const userData = scene.userData as Record<string, unknown> | undefined;
  if (userData !== undefined) userData[RENDER_KIND_KEY] = kind;
}
