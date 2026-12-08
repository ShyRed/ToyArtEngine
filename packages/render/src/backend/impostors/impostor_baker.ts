/**
 * The Impostor baker (REN-39; M21 contract §13): renders a species' meshes, through their own
 * (toy) materials and lit by the current key light, from the `IMPOSTOR_GRID²` hemi-octahedral
 * directions of `impostor_views.ts` into an atlas (`impostor_atlas.ts`), each view an
 * orthographic frame around the species' bounding sphere. Outlines are separate hull meshes and
 * are not part of the source, so the views have none.
 *
 * The source is one instance of each of the species' drawn meshes (instance 0 of an instanced
 * mesh), copied into a private scene so the main scene is never touched. Baking runs at load (and
 * on a re-bake) before the Frame's main render.
 *
 * @module
 */

import { IMPOSTOR_GRID, impostorViewDirection } from "../../impostors/impostor_views.ts";
import type { Any } from "../grass/grass_material.ts";
import { atlasCellRect } from "./impostor_atlas.ts";

/** The key light the views are lit by. */
export interface ImpostorLight {
  /** Direction the light travels (towards the ground), need not be normalised. */
  readonly direction: { readonly x: number; readonly y: number; readonly z: number };
  readonly color: Any;
  readonly intensity: number;
  /** Ambient intensity under the key light. */
  readonly ambient: number;
}

/** What a bake measured: the bounding sphere of the source in world space. */
export interface ImpostorBounds {
  readonly centre: { readonly x: number; readonly y: number; readonly z: number };
  readonly radius: number;
}

/** The private scene of a bake: one-instance copies of `sources` and the light. */
function bakeScene(three: Any, sources: readonly Any[], light: ImpostorLight): Any {
  const scene = new three.Scene();
  const matrix = new three.Matrix4();
  for (const source of sources) {
    source.updateWorldMatrix(true, false);
    let copy: Any;
    if (source.isInstancedMesh === true) {
      copy = new three.InstancedMesh(source.geometry, source.material, 1);
      source.getMatrixAt(0, matrix);
      copy.setMatrixAt(0, matrix);
    } else {
      copy = new three.Mesh(source.geometry, source.material);
    }
    copy.matrixAutoUpdate = false;
    copy.matrix.copy(source.matrixWorld);
    copy.frustumCulled = false;
    scene.add(copy);
  }
  scene.add(new three.AmbientLight(0xffffff, light.ambient));
  const key = new three.DirectionalLight(light.color, light.intensity);
  key.position.set(-light.direction.x, -light.direction.y, -light.direction.z);
  scene.add(key, key.target);
  scene.updateMatrixWorld(true);
  return scene;
}

/**
 * Bakes `sources` into `atlas` (cells of `viewSize` px) and returns their bounds, or null when the
 * sources have no extent. Restores the renderer's target, viewport, scissor and clear colour.
 */
export function bakeImpostor(
  three: Any,
  renderer: Any,
  sources: readonly Any[],
  light: ImpostorLight,
  atlas: Any,
  viewSize: number,
): ImpostorBounds | null {
  const scene = bakeScene(three, sources, light);
  const box = new three.Box3().setFromObject(scene, true);
  if (box.isEmpty()) return null;
  const sphere = box.getBoundingSphere(new three.Sphere());
  const radius = Math.max(sphere.radius, 1e-3);
  const camera = new three.OrthographicCamera(-radius, radius, radius, -radius, 0.01, radius * 4);
  const previousTarget = renderer.getRenderTarget();
  const previousClear = renderer.getClearColor(new three.Color());
  const previousAlpha = renderer.getClearAlpha();
  const previousAutoClear = renderer.autoClear;
  renderer.setRenderTarget(atlas);
  renderer.setClearColor(0x000000, 0);
  renderer.clear(true, true, true);
  // One clear for the whole atlas: a per-view clear would wipe the views drawn before it.
  renderer.autoClear = false;
  atlas.scissorTest = true;
  const direction = { x: 0, y: 0, z: 0 };
  try {
    for (let cell = 0; cell < IMPOSTOR_GRID * IMPOSTOR_GRID; cell++) {
      impostorViewDirection(cell, direction);
      camera.position.set(
        sphere.center.x + direction.x * radius * 2,
        sphere.center.y + direction.y * radius * 2,
        sphere.center.z + direction.z * radius * 2,
      );
      // Straight down the up axis needs another up vector.
      camera.up.set(0, direction.y > 0.999 ? 0 : 1, direction.y > 0.999 ? -1 : 0);
      camera.lookAt(sphere.center);
      camera.updateMatrixWorld();
      const rect = atlasCellRect(cell, viewSize);
      const y = rect.y;
      atlas.viewport.set(rect.x, y, rect.size, rect.size);
      atlas.scissor.set(rect.x, y, rect.size, rect.size);
      renderer.render(scene, camera);
    }
  } finally {
    atlas.scissorTest = false;
    atlas.viewport.set(0, 0, atlas.width, atlas.height);
    atlas.scissor.set(0, 0, atlas.width, atlas.height);
    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(previousClear, previousAlpha);
    renderer.autoClear = previousAutoClear;
    scene.clear();
  }
  return { centre: { x: sphere.center.x, y: sphere.center.y, z: sphere.center.z }, radius };
}
