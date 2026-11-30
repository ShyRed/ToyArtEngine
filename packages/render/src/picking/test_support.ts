/**
 * Test support for the picking and View Override tests (not exported by `mod.ts`): the real
 * three.js module (CPU objects only, no renderer), a snapshot of a placed camera, and plain meshes.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import { applyOrthographicView, applyPerspectiveView } from "../editor_view/view_override.ts";
import { ProjectionSnapshot } from "../projection.ts";
import type { ViewOverride } from "../renderer.ts";
import type { Mesh, Object3D, ThreeModule } from "../backend/three_types.ts";
import { toyThree } from "../backend/materials/toy_three.ts";

/** The real `three/webgpu` module. */
export const three = (await import("three/webgpu")) as unknown as ThreeModule;

/** The canvas size of every test snapshot (CSS px). */
export const WIDTH = 800;
export const HEIGHT = 400;

/** A view looking down −Z from `position` (perspective unless `orthographic`). */
export function viewAt(position: Vec3, overrides: Partial<ViewOverride> = {}): ViewOverride {
  return {
    position,
    yawDeg: 0,
    pitchDeg: 0,
    projection: "perspective",
    fovDeg: 60,
    orthoHeight: 10,
    near: 0.1,
    far: 200,
    ...overrides,
  };
}

/** The snapshot of a Frame drawn through `view` with the Floating Origin at `origin`. */
export function snapshotOf(
  view: ViewOverride,
  origin: Vec3 = { x: 0, y: 0, z: 0 },
): ProjectionSnapshot {
  const aspect = WIDTH / HEIGHT;
  const snapshot = new ProjectionSnapshot();
  if (view.projection === "orthographic") {
    const camera = new three.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
    applyOrthographicView(camera, view, aspect, origin);
    snapshot.capture(
      camera.projectionMatrix.elements,
      camera.matrixWorldInverse.elements,
      camera.near,
      camera.far,
      origin,
      WIDTH,
      HEIGHT,
    );
  } else {
    const camera = new three.PerspectiveCamera(50, aspect, 0.1, 100);
    applyPerspectiveView(camera, view, aspect, origin);
    snapshot.capture(
      camera.projectionMatrix.elements,
      camera.matrixWorldInverse.elements,
      camera.near,
      camera.far,
      origin,
      WIDTH,
      HEIGHT,
    );
  }
  return snapshot;
}

/** A unit box mesh at an origin-relative position, with its matrices current. */
export function box(position: Vec3, size = 1): Mesh {
  const material = new (toyThree(three).MeshBasicNodeMaterial)();
  const mesh = new three.Mesh(new three.BoxGeometry(size, size, size), material);
  mesh.position.x = position.x;
  mesh.position.y = position.y;
  mesh.position.z = position.z;
  mesh.updateMatrixWorld(true);
  return mesh;
}

/** Updates the world matrices of `object` and its children. */
export function settle(object: Object3D): Object3D {
  object.updateMatrixWorld(true);
  return object;
}
