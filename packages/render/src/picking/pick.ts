/**
 * `renderer.pick` (REN-25, M08 contract §6.1): the closest drawn Entity under a canvas point, by CPU
 * ray intersection on the derived three.js objects (three's `Raycaster`: bounding spheres, then
 * triangles; no GPU read-back).
 *
 * - Candidates are the drawn Entities' render objects (mesh slots, glTF model slots, Paper
 *   Cutouts), each tagged with its Entity id; a hit on any descendant mesh maps to that Entity.
 *   A batch of several Entities (an Owner Batch, M23 §4.1) resolves each hit's instance to its
 *   Entity through the candidate's `ownerAt`; the nearest accepted instance wins.
 * - Never hit: outline hulls and the selection outline (children named `hull:` / `selection:`),
 *   invisible objects (culled, `hidden`, editor-hidden), and whatever the caller rejects
 *   (editor-locked Entities, `PickOptions.ignore`, layers outside `PickOptions.layers`). Debug lines
 *   live in their own scene and are never candidates.
 * - The ray is origin-relative (render space); the hit point is returned origin-relative too and
 *   the backend adds the Floating Origin back.
 *
 * Budget: ≤ {@link PICK_BUDGET_MS} ms for 500 Entities on the reference machine (`pick_bench.ts`).
 * Picking allocates (three's intersection records); it runs on pointer events, not per Frame.
 *
 * @module
 */

import type { EntityId, Vec3 } from "@toyart/core";
import type { MeshLayer } from "../renderer.ts";
import type { Intersection, Object3D, Raycaster, ThreeModule } from "../backend/three_types.ts";

/** TUNED (M08 §6.1): the pick budget for 500 Entities on the reference machine, in ms. */
export const PICK_BUDGET_MS = 2;

/** Name prefixes of derived children that picking skips (outline hulls, the selection outline). */
const SKIPPED_PREFIXES = ["hull:", "selection:"] as const;

/** One drawn Entity as picking sees it. */
export interface PickCandidate {
  readonly id: EntityId;
  /** The Entity's render object (a mesh, a model slot's root group, a cutout card). */
  readonly object: Object3D;
  /** The culling class (`mesh.layer`, `model.layer`; cutouts are "props"). */
  readonly layer: MeshLayer;
  /**
   * Since M23 (§4.1): set for a batch that draws several Entities (an Owner Batch). A hit on
   * instance `instanceId` of `object` belongs to the Entity it returns (null: none, a hidden
   * instance); `id` is then only a representative, and `accept` sees the resolved Entity.
   */
  readonly ownerAt?: (object: Object3D, instanceId: number) => EntityId | null;
}

/** The closest hit of one pick, render space. */
export interface RawPickHit {
  readonly id: EntityId;
  readonly distance: number;
  /** Origin-relative hit point. */
  readonly point: Vec3;
  /** Unit World-space normal. */
  readonly normal: Vec3;
}

/** The members of a mesh picking reads beyond `Object3D`. */
interface MeshLike extends Object3D {
  readonly isMesh?: boolean;
  readonly isLine?: boolean;
  readonly isPoints?: boolean;
}

/** True for a derived child picking never tests (hulls, the selection outline). */
export function isSkippedChild(object: Object3D): boolean {
  const name = object.name;
  for (const prefix of SKIPPED_PREFIXES) if (name.startsWith(prefix)) return true;
  return false;
}

/** Appends the visible meshes of `object` (itself and descendants, without skipped children). */
export function collectPickableMeshes(object: Object3D, out: Object3D[]): void {
  if (!object.visible || isSkippedChild(object)) return;
  const mesh = object as MeshLike;
  if (mesh.isMesh === true && mesh.isLine !== true && mesh.isPoints !== true) out.push(object);
  const children = object.children;
  for (let i = 0; i < children.length; i++) collectPickableMeshes(children[i], out);
}

/** The World-space unit normal of a local `normal` under `matrixWorld` (inverse transpose). */
export function worldNormal(
  elements: ArrayLike<number>,
  normal: Readonly<Vec3>,
  out: Vec3,
): Vec3 {
  const a = elements[0], b = elements[4], c = elements[8];
  const d = elements[1], e = elements[5], f = elements[9];
  const g = elements[2], h = elements[6], i = elements[10];
  // Cofactor matrix of the 3×3 part: proportional to its inverse transpose.
  const c00 = e * i - f * h, c01 = -(d * i - f * g), c02 = d * h - e * g;
  const c10 = -(b * i - c * h), c11 = a * i - c * g, c12 = -(a * h - b * g);
  const c20 = b * f - c * e, c21 = -(a * f - c * d), c22 = a * e - b * d;
  const x = c00 * normal.x + c01 * normal.y + c02 * normal.z;
  const y = c10 * normal.x + c11 * normal.y + c12 * normal.z;
  const z = c20 * normal.x + c21 * normal.y + c22 * normal.z;
  const length = Math.hypot(x, y, z);
  if (!(length > 0)) {
    out.x = 0;
    out.y = 1;
    out.z = 0;
    return out;
  }
  // A mirroring transform (negative determinant) flips the cofactor direction back.
  const determinant = a * c00 + b * c01 + c * c02;
  const sign = determinant < 0 ? -1 : 1;
  out.x = (sign * x) / length;
  out.y = (sign * y) / length;
  out.z = (sign * z) / length;
  return out;
}

/** CPU picking against candidates with one reused `Raycaster`. */
export class Picker {
  readonly #raycaster: Raycaster;
  readonly #meshes: Object3D[] = [];
  readonly #hits: Intersection[] = [];

  constructor(three: Pick<ThreeModule, "Raycaster">) {
    this.#raycaster = new three.Raycaster();
  }

  /**
   * The closest hit along the origin-relative ray (`direction` a unit vector) within `far` metres
   * among the candidates `accept` lets through, or null.
   */
  pick(
    candidates: Iterable<PickCandidate>,
    origin: Readonly<Vec3>,
    direction: Readonly<Vec3>,
    far: number,
    accept: (candidate: PickCandidate) => boolean,
  ): RawPickHit | null {
    const raycaster = this.#raycaster;
    raycaster.ray.origin.set(origin.x, origin.y, origin.z);
    raycaster.ray.direction.set(direction.x, direction.y, direction.z);
    raycaster.near = 0;
    raycaster.far = far;
    let best: Intersection | null = null;
    let bestId: EntityId = -1 as EntityId;
    const meshes = this.#meshes;
    const hits = this.#hits;
    for (const candidate of candidates) {
      const ownerAt = candidate.ownerAt;
      if (ownerAt === undefined && !accept(candidate)) continue;
      meshes.length = 0;
      collectPickableMeshes(candidate.object, meshes);
      for (let m = 0; m < meshes.length; m++) {
        hits.length = 0;
        raycaster.intersectObject(meshes[m], false, hits);
        let hit: Intersection | undefined = hits[0];
        let id = candidate.id;
        if (ownerAt !== undefined) {
          hit = undefined;
          for (const each of hits) { // nearest first
            const owner = ownerAt(each.object, each.instanceId ?? -1);
            if (owner === null || !accept({ ...candidate, id: owner })) continue;
            hit = each;
            id = owner;
            break;
          }
        }
        if (hit !== undefined && (best === null || hit.distance < best.distance)) {
          best = hit;
          bestId = id;
        }
      }
    }
    meshes.length = 0;
    hits.length = 0;
    if (best === null) return null;
    const normal: Vec3 = { x: 0, y: 1, z: 0 };
    const local = best.face?.normal;
    if (local !== undefined && local !== null) {
      worldNormal(best.object.matrixWorld.elements, local, normal);
      // Face the ray: a back face (double-sided cutouts) reports the side that was hit.
      const facing = normal.x * direction.x + normal.y * direction.y + normal.z * direction.z;
      if (facing > 0) {
        normal.x = -normal.x;
        normal.y = -normal.y;
        normal.z = -normal.z;
      }
    }
    return {
      id: bestId,
      distance: best.distance,
      point: { x: best.point.x, y: best.point.y, z: best.point.z },
      normal,
    };
  }
}
