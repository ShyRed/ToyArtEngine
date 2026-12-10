/**
 * The Impostor baker (REN-39; M21 contract §13): renders a species' meshes, through their own
 * (toy) materials and lit by the current key light, from the `IMPOSTOR_GRID²` hemi-octahedral
 * directions of `impostor_views.ts` into an atlas (`impostor_atlas.ts`), each view an
 * orthographic frame around the species' bounding sphere. Outlines are separate hull meshes and
 * are not part of the source, so the views have none.
 *
 * The source is a copy of each of the species' drawn meshes, every instance of an instanced mesh
 * included, put into the baker's private scene so the main scene is never touched. The scene, its
 * ambient and key lights and the camera live as long as the baker: three keys a mesh's node build
 * by the lights it is lit by (`LightsNode` hashes the light ids), so lights made anew for every
 * bake would build every material of the species again and keep each build cached. Baking runs at
 * load (and on a re-bake) before the Frame's main render.
 *
 * @module
 */

import { IMPOSTOR_GRID, impostorViewDirection } from "../../impostors/impostor_views.ts";
import type { Any } from "../grass/grass_material.ts";
import { atlasCellRect } from "./impostor_atlas.ts";
import { markRenderKind } from "../passes/render_pass_tags.ts";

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

/** Bakes Impostor atlases through one private scene, lights and camera (see the module doc). */
export class ImpostorBaker {
  readonly #three: Any;
  readonly #renderer: Any;
  readonly #scene: Any;
  readonly #ambient: Any;
  readonly #key: Any;
  readonly #camera: Any;
  readonly #copies: Any[] = [];

  constructor(three: Any, renderer: Any) {
    this.#three = three;
    this.#renderer = renderer;
    this.#scene = new three.Scene();
    markRenderKind(this.#scene, "bake"); // M24 §4.2: Impostor bakes
    this.#ambient = new three.AmbientLight(0xffffff, 1);
    this.#key = new three.DirectionalLight(0xffffff, 1);
    this.#scene.add(this.#ambient, this.#key, this.#key.target);
    this.#camera = new three.OrthographicCamera(-1, 1, 1, -1, 0.01, 4);
  }

  /**
   * Bakes `sources` into `atlas` (cells of `viewSize` px) and returns their bounds, or null when
   * the sources have no extent. Restores the renderer's target, viewport, scissor and clear colour.
   */
  bake(
    sources: readonly Any[],
    light: ImpostorLight,
    atlas: Any,
    viewSize: number,
  ): ImpostorBounds | null {
    const three = this.#three;
    this.#light(light);
    this.#addCopies(sources);
    try {
      const box = new three.Box3();
      // Precise (per vertex) for plain meshes; an instanced copy's own box covers every instance.
      for (const copy of this.#copies) box.expandByObject(copy, copy.isInstancedMesh !== true);
      if (box.isEmpty()) return null;
      const sphere = box.getBoundingSphere(new three.Sphere());
      const radius = Math.max(sphere.radius, 1e-3);
      this.#render(sphere.center, radius, atlas, viewSize);
      return { centre: { x: sphere.center.x, y: sphere.center.y, z: sphere.center.z }, radius };
    } finally {
      for (const copy of this.#copies) this.#scene.remove(copy);
      this.#copies.length = 0;
    }
  }

  /** Detaches the lights (the sources' geometry and materials belong to their owners). */
  dispose(): void {
    this.#scene.clear();
    this.#key.dispose?.();
    this.#ambient.dispose?.();
  }

  #light(light: ImpostorLight): void {
    this.#ambient.intensity = light.ambient;
    this.#key.color.set(light.color);
    this.#key.intensity = light.intensity;
    this.#key.position.set(-light.direction.x, -light.direction.y, -light.direction.z);
    this.#key.target.position.set(0, 0, 0);
  }

  /** Copies of the sources at their world placement, every instance of an instanced source. */
  #addCopies(sources: readonly Any[]): void {
    const three = this.#three;
    for (const source of sources) {
      source.updateWorldMatrix(true, false);
      let copy: Any;
      if (source.isInstancedMesh === true) {
        const count = Math.max(source.count ?? 1, 1);
        copy = new three.InstancedMesh(source.geometry, source.material, count);
        copy.instanceMatrix.array.set(source.instanceMatrix.array.subarray(0, count * 16));
        copy.instanceMatrix.needsUpdate = true;
        copy.computeBoundingBox?.();
      } else {
        copy = new three.Mesh(source.geometry, source.material);
      }
      copy.matrixAutoUpdate = false;
      copy.matrix.copy(source.matrixWorld);
      copy.frustumCulled = false;
      this.#copies.push(copy);
      this.#scene.add(copy);
    }
    this.#scene.updateMatrixWorld(true);
  }

  #render(centre: Any, radius: number, atlas: Any, viewSize: number): void {
    const renderer = this.#renderer;
    const camera = this.#camera;
    camera.left = -radius;
    camera.right = radius;
    camera.top = radius;
    camera.bottom = -radius;
    camera.near = 0.01;
    camera.far = radius * 4;
    camera.updateProjectionMatrix();
    const previousTarget = renderer.getRenderTarget();
    const previousClear = renderer.getClearColor(new this.#three.Color());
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
          centre.x + direction.x * radius * 2,
          centre.y + direction.y * radius * 2,
          centre.z + direction.z * radius * 2,
        );
        // Straight down the up axis needs another up vector.
        camera.up.set(0, direction.y > 0.999 ? 0 : 1, direction.y > 0.999 ? -1 : 0);
        camera.lookAt(centre);
        camera.updateMatrixWorld();
        const rect = atlasCellRect(cell, viewSize);
        atlas.viewport.set(rect.x, rect.y, rect.size, rect.size);
        atlas.scissor.set(rect.x, rect.y, rect.size, rect.size);
        renderer.render(this.#scene, camera);
      }
    } finally {
      atlas.scissorTest = false;
      atlas.viewport.set(0, 0, atlas.width, atlas.height);
      atlas.scissor.set(0, 0, atlas.width, atlas.height);
      renderer.setRenderTarget(previousTarget);
      renderer.setClearColor(previousClear, previousAlpha);
      renderer.autoClear = previousAutoClear;
    }
  }
}

/**
 * Bakes `sources` into `atlas` once, through a baker of its own (tests and one-off bakes; the
 * Impostor renderer keeps one {@link ImpostorBaker}).
 */
export function bakeImpostor(
  three: Any,
  renderer: Any,
  sources: readonly Any[],
  light: ImpostorLight,
  atlas: Any,
  viewSize: number,
): ImpostorBounds | null {
  const baker = new ImpostorBaker(three, renderer);
  try {
    return baker.bake(sources, light, atlas, viewSize);
  } finally {
    baker.dispose();
  }
}
