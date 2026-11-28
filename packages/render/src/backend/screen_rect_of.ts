/**
 * `renderer.screenRect` for a render object (M03 contract §8.3): the object's local geometry
 * bounds through its world matrix and the camera's view-projection (camera state prepared like a
 * deterministic capture by the backend), via the pure `projectBoundsToRect`.
 *
 * @module
 */

import type { ScreenRect } from "../renderer.ts";
import { multiplyMatrices, projectBoundsToRect } from "./screen_rect.ts";
import type { Box3, Matrix4, PerspectiveCamera } from "./three_types.ts";

/** The members of a mesh (or Paper Cutout mesh) this file reads. */
interface BoundedObject {
  readonly matrixWorld: Matrix4;
  readonly geometry?: { boundingBox: Box3 | null; computeBoundingBox(): void };
  updateMatrixWorld(force?: boolean): void;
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
  const geometry = target.geometry;
  if (geometry === undefined) return null;
  if (geometry.boundingBox === null) geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (box === null) return null;
  target.updateMatrixWorld(true);
  camera.updateMatrixWorld();
  multiplyMatrices(
    camera.projectionMatrix.elements,
    camera.matrixWorldInverse.elements,
    viewProjection,
  );
  return projectBoundsToRect(
    box.min,
    box.max,
    target.matrixWorld.elements,
    viewProjection,
    width,
    height,
  );
}
