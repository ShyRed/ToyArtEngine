/**
 * `renderer.pick`, `pickRect` and `screenRay` on one browser backend (M08 contract §6.1): the pure
 * picking modules (`picking/*.ts`) on the backend's drawn objects and the camera of the last drawn
 * Frame (`ProjectionSnapshot`, the View Override included). Editor-hidden and editor-locked
 * Entities are never picked; `PickOptions` filter by layer and by a caller predicate.
 *
 * @module
 */

import type { Entity, EntityId, World } from "@toyart/core";
import { type PickCandidate, Picker } from "../picking/pick.ts";
import { pickRectCandidates } from "../picking/pick_rect.ts";
import { screenRayFrom } from "../picking/screen_ray.ts";
import type { ProjectionSnapshot } from "../projection.ts";
import type { MutableRay, PickHit, PickOptions, ScreenRectLike } from "../renderer.ts";
import type { EditorSeams } from "./editor_seams.ts";
import type { ThreeModule } from "./three_types.ts";

/** Picking on one backend (see the module doc). */
export class EditorPicking {
  readonly #three: ThreeModule;
  readonly #world: World;
  readonly #editor: EditorSeams;
  readonly #projection: ProjectionSnapshot;
  #picker: Picker | null = null;
  readonly #ray: MutableRay = { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: -1 } };

  constructor(
    three: ThreeModule,
    world: World,
    editor: EditorSeams,
    projection: ProjectionSnapshot,
  ) {
    this.#three = three;
    this.#world = world;
    this.#editor = editor;
    this.#projection = projection;
  }

  /** `renderer.screenRay`: allocation-free. */
  screenRay(x: number, y: number, out: MutableRay): boolean {
    return screenRayFrom(this.#projection, x, y, out);
  }

  /** `renderer.pick`. */
  pick(x: number, y: number, options: PickOptions = {}): PickHit | null {
    const ray = this.#ray;
    if (!this.screenRay(x, y, ray)) return null;
    const origin = this.#projection.origin;
    const picker = this.#picker ??= new Picker(this.#three);
    const hit = picker.pick(
      this.#editor.candidates(),
      {
        x: ray.origin.x - origin.x,
        y: ray.origin.y - origin.y,
        z: ray.origin.z - origin.z,
      },
      ray.direction,
      this.#projection.far * 2,
      this.#accept(options),
    );
    if (hit === null) return null;
    const entity = this.#world.get(hit.id);
    if (entity === undefined) return null;
    return {
      entity,
      point: { x: hit.point.x + origin.x, y: hit.point.y + origin.y, z: hit.point.z + origin.z },
      normal: hit.normal,
      distance: hit.distance,
    };
  }

  /** `renderer.pickRect`. */
  pickRect(rect: ScreenRectLike, options: PickOptions = {}): readonly Entity[] {
    const ids = pickRectCandidates(
      this.#editor.candidates(),
      this.#projection,
      rect,
      this.#accept(options),
    );
    const entities: Entity[] = [];
    for (const id of ids) {
      const entity = this.#world.get(id);
      if (entity !== undefined) entities.push(entity);
    }
    return entities;
  }

  /** The candidate filter of one call: pickable (not hidden or locked), layers, `ignore`. */
  #accept(options: PickOptions): (candidate: PickCandidate) => boolean {
    const visibility = this.#editor.visibility;
    const layers = options.layers;
    const ignore = options.ignore;
    const world = this.#world;
    return (candidate) => {
      if (!visibility.pickable(candidate.id)) return false;
      if (layers !== undefined && !layers.includes(candidate.layer)) return false;
      if (ignore === undefined) return true;
      const entity = world.get(candidate.id as EntityId);
      return entity !== undefined && !ignore(entity);
    };
  }
}
