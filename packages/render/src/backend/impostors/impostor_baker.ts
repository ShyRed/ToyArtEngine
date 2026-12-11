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
 * bake would build every material of the species again and keep each build cached. Baking runs
 * before the Frame's main render.
 *
 * Since M23 (§9.3) a bake runs in slices: {@link ImpostorBaker.begin} copies the sources, measures
 * their bounds and clears the atlas; {@link ImpostorBaker.renderViews} draws the next views (play
 * draws {@link IMPOSTOR_VIEWS_PER_FRAME} per Frame). A job keeps its copies and light until it is
 * done or cancelled and puts them into the private scene only while one of its slices renders.
 * {@link ImpostorBaker.bake} renders every view at once.
 *
 * @module
 */

import { IMPOSTOR_GRID, impostorViewDirection } from "../../impostors/impostor_views.ts";
import type { Any } from "../grass/grass_material.ts";
import { atlasCellRect } from "./impostor_atlas.ts";
import { markRenderKind } from "../passes/render_pass_tags.ts";

/** Atlas views a sliced Impostor bake renders per Frame (M23 §9.3), of `IMPOSTOR_GRID²`. TUNED. */
export const IMPOSTOR_VIEWS_PER_FRAME = 8;

/** Views of one atlas. */
export const IMPOSTOR_ATLAS_VIEWS = IMPOSTOR_GRID * IMPOSTOR_GRID;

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

/** A sliced bake in progress (see the module doc). */
export interface ImpostorBakeJob {
  /** The bounds of the sources, measured when the bake began. */
  readonly bounds: ImpostorBounds;
  /** The atlas render target the views are drawn into. */
  readonly atlas: Any;
  readonly viewSize: number;
  /** Views drawn so far (0 … {@link IMPOSTOR_ATLAS_VIEWS}). */
  readonly viewsDone: number;
  /** True once every view is drawn. */
  readonly done: boolean;
}

/** The baker's own record of a job. */
interface BakeJobState extends ImpostorBakeJob {
  viewsDone: number;
  done: boolean;
  readonly light: ImpostorLight;
  /** The source copies (their geometry and materials belong to the sources' owners). */
  readonly copies: readonly Any[];
}

/** Bakes Impostor atlases through one private scene, lights and camera (see the module doc). */
export class ImpostorBaker {
  readonly #three: Any;
  readonly #renderer: Any;
  readonly #scene: Any;
  readonly #ambient: Any;
  readonly #key: Any;
  readonly #camera: Any;
  readonly #direction = { x: 0, y: 0, z: 0 };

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
   * Bakes `sources` into `atlas` (cells of `viewSize` px) at once and returns their bounds, or
   * null when the sources have no extent. Restores the renderer's target, viewport, scissor and
   * clear colour.
   */
  bake(
    sources: readonly Any[],
    light: ImpostorLight,
    atlas: Any,
    viewSize: number,
  ): ImpostorBounds | null {
    const job = this.begin(sources, light, atlas, viewSize);
    if (job === null) return null;
    this.renderViews(job, IMPOSTOR_ATLAS_VIEWS);
    return job.bounds;
  }

  /**
   * Starts a sliced bake of `sources` into `atlas`: copies the sources at their world placement
   * now (later moves of the sources do not reach the views), measures their bounds and clears the
   * atlas. Null when the sources have no extent (nothing to bake).
   */
  begin(
    sources: readonly Any[],
    light: ImpostorLight,
    atlas: Any,
    viewSize: number,
  ): ImpostorBakeJob | null {
    const three = this.#three;
    const copies = this.#copiesOf(sources);
    const box = new three.Box3();
    // Precise (per vertex) for plain meshes; an instanced copy's own box covers every instance.
    for (const copy of copies) box.expandByObject(copy, copy.isInstancedMesh !== true);
    if (box.isEmpty()) return null;
    const sphere = box.getBoundingSphere(new three.Sphere());
    const radius = Math.max(sphere.radius, 1e-3);
    this.#clear(atlas);
    const job: BakeJobState = {
      bounds: { centre: { x: sphere.center.x, y: sphere.center.y, z: sphere.center.z }, radius },
      atlas,
      viewSize,
      viewsDone: 0,
      done: false,
      // A copy: the key light's direction and colour objects change while the slices run.
      light: {
        direction: { x: light.direction.x, y: light.direction.y, z: light.direction.z },
        color: typeof light.color?.clone === "function" ? light.color.clone() : light.color,
        intensity: light.intensity,
        ambient: light.ambient,
      },
      copies,
    };
    return job;
  }

  /**
   * Draws the next `count` views of `job` (fewer when fewer are left; at least one) and returns
   * true once every view is drawn. Restores the renderer's target, viewport, scissor and clear
   * state.
   */
  renderViews(job: ImpostorBakeJob, count: number): boolean {
    const state = job as BakeJobState;
    if (state.done) return true;
    const last = Math.min(IMPOSTOR_ATLAS_VIEWS, state.viewsDone + Math.max(1, Math.floor(count)));
    this.#light(state.light);
    for (const copy of state.copies) this.#scene.add(copy);
    this.#scene.updateMatrixWorld(true);
    try {
      this.#render(state, last);
    } finally {
      for (const copy of state.copies) this.#scene.remove(copy);
    }
    state.viewsDone = last;
    state.done = last >= IMPOSTOR_ATLAS_VIEWS;
    return state.done;
  }

  /** Drops a job before it is done: no more views are drawn (its atlas belongs to the caller). */
  cancel(job: ImpostorBakeJob): void {
    (job as BakeJobState).done = true;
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
  #copiesOf(sources: readonly Any[]): Any[] {
    const three = this.#three;
    const copies: Any[] = [];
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
      copy.updateMatrixWorld(true); // the bounds are measured before the copy joins the scene
      copy.frustumCulled = false;
      copies.push(copy);
    }
    return copies;
  }

  /** Clears the whole atlas once: a per-view clear would wipe the views drawn before it. */
  #clear(atlas: Any): void {
    const renderer = this.#renderer;
    const previousTarget = renderer.getRenderTarget();
    const previousClear = renderer.getClearColor(new this.#three.Color());
    const previousAlpha = renderer.getClearAlpha();
    try {
      renderer.setRenderTarget(atlas);
      renderer.setClearColor(0x000000, 0);
      renderer.clear(true, true, true);
    } finally {
      renderer.setRenderTarget(previousTarget);
      renderer.setClearColor(previousClear, previousAlpha);
    }
  }

  /** Draws the views from `job.viewsDone` up to (not including) `last`. */
  #render(job: BakeJobState, last: number): void {
    const renderer = this.#renderer;
    const camera = this.#camera;
    const { atlas, viewSize } = job;
    const { centre, radius } = job.bounds;
    camera.left = -radius;
    camera.right = radius;
    camera.top = radius;
    camera.bottom = -radius;
    camera.near = 0.01;
    camera.far = radius * 4;
    camera.updateProjectionMatrix();
    const previousTarget = renderer.getRenderTarget();
    const previousAutoClear = renderer.autoClear;
    renderer.setRenderTarget(atlas);
    renderer.autoClear = false; // the atlas was cleared once when the bake began
    atlas.scissorTest = true;
    const direction = this.#direction;
    try {
      for (let cell = job.viewsDone; cell < last; cell++) {
        impostorViewDirection(cell, direction);
        camera.position.set(
          centre.x + direction.x * radius * 2,
          centre.y + direction.y * radius * 2,
          centre.z + direction.z * radius * 2,
        );
        // Straight down the up axis needs another up vector.
        camera.up.set(0, direction.y > 0.999 ? 0 : 1, direction.y > 0.999 ? -1 : 0);
        camera.lookAt(centre.x, centre.y, centre.z);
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
