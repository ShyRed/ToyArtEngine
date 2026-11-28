/**
 * Scene queries on Rapier (PHY-05; M02 contract §4.5): raycast, shape cast and overlap. One `Ray`
 * and one shape object per kind per World, reused for every call (their fields are plain JS and
 * converted by Rapier per call). Positions are origin-relative here; the `physics` Resource
 * converts. Hits resolve through the slot map, so a removed collider is never reported.
 *
 * Rapier allocates about 1.2 KB of JS per ray (VERIFIED); hot loops of thousands of queries per Tick
 * are not a supported pattern.
 *
 * @module
 */

import type { EntityId, Quat, Vec3 } from "@toyart/core";
import { LayerTable } from "../collision_layers.ts";
import type { QueryShape } from "../physics_world.ts";
import type { BackendHit } from "./physics_backend.ts";
import type { RapierHost } from "./rapier_host.ts";
import type {
  BallShape,
  CapsuleShape,
  Collider,
  CuboidShape,
  RapierShape,
  Ray,
} from "./rapier_types.ts";

const IDENTITY: Readonly<Quat> = Object.freeze({ x: 0, y: 0, z: 0, w: 1 });

/** The reusable query objects of one Rapier World. */
export class RapierQueries {
  readonly #host: RapierHost;
  readonly #ray: Ray;
  readonly #ball: BallShape;
  readonly #cuboid: CuboidShape;
  readonly #capsule: CapsuleShape;
  /** Entities collected by the overlap callback (bound once). */
  #overlapOut: EntityId[] = [];
  readonly #collect = (collider: Collider): boolean => {
    const slot = this.#host.slotOfCollider(collider.handle);
    if (slot !== undefined) this.#overlapOut.push(slot.entity);
    return true;
  };
  readonly #ascending = (a: EntityId, b: EntityId): number => a - b;

  constructor(host: RapierHost) {
    this.#host = host;
    const { Ray, Ball, Cuboid, Capsule } = host.rapier;
    this.#ray = new Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.#ball = new Ball(0.5);
    this.#cuboid = new Cuboid(0.5, 0.5, 0.5);
    this.#capsule = new Capsule(0.5, 0.5);
  }

  /** Closest hit along a unit `direction` (origin-relative). */
  castRay(
    origin: Readonly<Vec3>,
    direction: Readonly<Vec3>,
    maxDistance: number,
    mask: number,
    exclude: EntityId | null,
    includeSensors: boolean,
    out: BackendHit,
  ): boolean {
    const ray = this.#ray;
    ray.origin.x = origin.x;
    ray.origin.y = origin.y;
    ray.origin.z = origin.z;
    ray.dir.x = direction.x;
    ray.dir.y = direction.y;
    ray.dir.z = direction.z;
    const hit = this.#host.world.castRayAndGetNormal(
      ray,
      maxDistance,
      true,
      this.#flags(includeSensors),
      LayerTable.queryGroups(mask),
      this.#excluded(exclude),
    );
    if (hit === null) return false;
    const slot = this.#host.slotOfCollider(hit.collider.handle);
    if (slot === undefined) return false;
    out.entity = slot.entity;
    out.distance = hit.timeOfImpact;
    out.point.x = origin.x + direction.x * hit.timeOfImpact;
    out.point.y = origin.y + direction.y * hit.timeOfImpact;
    out.point.z = origin.z + direction.z * hit.timeOfImpact;
    out.normal.x = hit.normal.x;
    out.normal.y = hit.normal.y;
    out.normal.z = hit.normal.z;
    return true;
  }

  /** First hit of `shape` swept along a unit `direction` (origin-relative); overlapping at start: 0. */
  castShape(
    shape: QueryShape,
    origin: Readonly<Vec3>,
    direction: Readonly<Vec3>,
    maxDistance: number,
    mask: number,
    exclude: EntityId | null,
    includeSensors: boolean,
    out: BackendHit,
  ): boolean {
    const hit = this.#host.world.castShape(
      origin,
      rotationOf(shape),
      direction,
      this.#shape(shape),
      0,
      maxDistance,
      true,
      this.#flags(includeSensors),
      LayerTable.queryGroups(mask),
      this.#excluded(exclude),
    );
    if (hit === null) return false;
    const slot = this.#host.slotOfCollider(hit.collider.handle);
    if (slot === undefined) return false;
    out.entity = slot.entity;
    out.distance = hit.time_of_impact;
    out.point.x = hit.witness1.x;
    out.point.y = hit.witness1.y;
    out.point.z = hit.witness1.z;
    out.normal.x = hit.normal1.x;
    out.normal.y = hit.normal1.y;
    out.normal.z = hit.normal1.z;
    return true;
  }

  /** Entities overlapping `shape` at `position` (origin-relative), ascending, each once. */
  overlap(
    shape: QueryShape,
    position: Readonly<Vec3>,
    mask: number,
    exclude: EntityId | null,
    includeSensors: boolean,
    out: EntityId[],
  ): number {
    out.length = 0;
    this.#overlapOut = out;
    this.#host.world.intersectionsWithShape(
      position,
      rotationOf(shape),
      this.#shape(shape),
      this.#collect,
      this.#flags(includeSensors),
      LayerTable.queryGroups(mask),
      this.#excluded(exclude),
    );
    out.sort(this.#ascending);
    let unique = 0;
    for (let i = 0; i < out.length; i++) {
      if (i === 0 || out[i] !== out[unique - 1]) out[unique++] = out[i];
    }
    out.length = unique;
    return unique;
  }

  #flags(includeSensors: boolean): number {
    return includeSensors ? 0 : this.#host.rapier.QueryFilterFlags.EXCLUDE_SENSORS;
  }

  #excluded(exclude: EntityId | null): Collider | undefined {
    if (exclude === null) return undefined;
    return this.#host.slots.get(exclude)?.collider ?? undefined;
  }

  #shape(shape: QueryShape): RapierShape {
    switch (shape.kind) {
      case "sphere":
        this.#ball.radius = shape.radius;
        return this.#ball;
      case "box":
        this.#cuboid.halfExtents.x = shape.size.x / 2;
        this.#cuboid.halfExtents.y = shape.size.y / 2;
        this.#cuboid.halfExtents.z = shape.size.z / 2;
        return this.#cuboid;
      case "capsule":
        this.#capsule.radius = shape.radius;
        this.#capsule.halfHeight = Math.max(0, shape.height / 2 - shape.radius);
        return this.#capsule;
    }
  }
}

function rotationOf(shape: QueryShape): Readonly<Quat> {
  return shape.kind === "sphere" ? IDENTITY : shape.rotation ?? IDENTITY;
}
