/**
 * `renderer.screenRect` for a render object (M03 contract §8.3): the object's local geometry
 * bounds through its world matrix and the camera's view-projection (camera state prepared like a
 * deterministic capture by the backend), via the pure `projectBoundsToRect`. A render object
 * without its own geometry (a model group, such as a Toy Figure's skinned mesh with its hulls and
 * face) gives the union of its descendant meshes' rectangles.
 *
 * @module
 */

import type { ScreenRect } from "../renderer.ts";
import { multiplyMatrices, projectBoundsToRect, unionRects } from "./screen_rect.ts";
import type { Box3, Matrix4, PerspectiveCamera } from "./three_types.ts";

/** The members of a mesh (or Paper Cutout mesh) this file reads. */
interface BoundedObject {
  readonly matrixWorld: Matrix4;
  readonly geometry?: { boundingBox: Box3 | null; computeBoundingBox(): void };
  updateMatrixWorld(force?: boolean): void;
  traverse?(visit: (child: unknown) => void): void;
}

const viewProjection = new Float64Array(16);

/** The screen rectangle of `object` in a `width` × `height` image, or null (see the module doc). */
export function screenRectOf(
  object: unknown,
  camera: Pick<PerspectiveCamera, "projectionMatrix" | "matrixWorldInverse" | "updateMatrixWorld">,
  width: number,
  height: number,
): ScreenRect | null {
  const target = object as BoundedObject;
  camera.updateMatrixWorld();
  multiplyMatrices(
    camera.projectionMatrix.elements,
    camera.matrixWorldInverse.elements,
    viewProjection,
  );
  target.updateMatrixWorld(true);
  if (target.geometry !== undefined) return meshRect(target, width, height);
  const rects: ScreenRect[] = [];
  target.traverse?.((child) => {
    const mesh = child as BoundedObject;
    if (mesh === target || mesh.geometry === undefined) return;
    const rect = meshRect(mesh, width, height);
    if (rect !== null) rects.push(rect);
  });
  return unionRects(rects);
}

/** One mesh's rectangle through {@link viewProjection} (its world matrix is up to date). */
function meshRect(target: BoundedObject, width: number, height: number): ScreenRect | null {
  const geometry = target.geometry!;
  if (geometry.boundingBox === null) geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (box === null) return null;
  return projectBoundsToRect(
    box.min,
    box.max,
    target.matrixWorld.elements,
    viewProjection,
    width,
    height,
  );
}
