/**
 * The late-bound {@link CameraPhysics} seam (M02 contract §10.1, ADR 0032): `createGame` creates
 * the render Plugin before the World exists, so it passes this seam, and the engine Plugin's setup
 * binds it to the World (its disposer unbinds it). The seam reads the `physics` Resource at call
 * time; render never imports physics. Internal to engine.
 *
 * Every answer is a read: the seam never steps, moves or writes physics state (invariant P3), and
 * it allocates nothing per call (one reused sphere shape and query options object).
 *
 * @module
 */

import type { EntityId, Vec3, World } from "@toyart/core";
import { type CollisionLayer, defaultPhysicsOptions, type QueryShape } from "@toyart/physics";
import type { CameraPhysics } from "@toyart/render";

/** Straight down, for groundBelow (M03 §7.4). */
const DOWN: Readonly<Vec3> = /* @__PURE__ */ Object.freeze({ x: 0, y: -1, z: 0 });

/** CameraPhysics that is created before the World exists and bound to it later. */
export interface CameraPhysicsSeam extends CameraPhysics {
  /** Called by the engine Plugin's setup; `unbind()` by its disposer. */
  bind(world: World): void;
  unbind(): void;
}

/**
 * Unbound, or bound while physics is not ready: castSphere → null, grounded/groundY → undefined,
 * groundBelow → null.
 * `castSphere` and `groundBelow` (a ray straight down, M03 §7.4) hit only `blockingLayers` (PhysicsOptions.cameraBlockingLayers, default
 * `["world"]`) and never sensors.
 */
export function createCameraPhysicsSeam(
  blockingLayers: readonly CollisionLayer[] = defaultPhysicsOptions.cameraBlockingLayers,
): CameraPhysicsSeam {
  let bound: World | null = null;
  const sphere: { kind: "sphere"; radius: number } = { kind: "sphere", radius: 0 };
  const queryOptions: {
    layers: readonly CollisionLayer[];
    exclude: EntityId | null;
    includeSensors: false;
  } = { layers: blockingLayers, exclude: null, includeSensors: false };

  /** The bound World when its physics is ready, else null. */
  const readyWorld = (): World | null =>
    bound !== null && bound.resource("physics").ready ? bound : null;

  return {
    bind(world: World): void {
      bound = world;
    },
    unbind(): void {
      bound = null;
    },
    castSphere(
      origin: Readonly<Vec3>,
      direction: Readonly<Vec3>,
      maxDistance: number,
      radius: number,
      ignore: EntityId | null,
    ): number | null {
      const world = readyWorld();
      if (world === null) return null;
      sphere.radius = radius;
      queryOptions.exclude = ignore;
      const shape: QueryShape = sphere;
      const hit = world.resource("physics").shapeCast(
        shape,
        origin,
        direction,
        maxDistance,
        queryOptions,
      );
      return hit === null ? null : hit.distance;
    },
    grounded(entity: EntityId): boolean | undefined {
      return readyWorld()?.get(entity)?.characterState?.grounded;
    },
    groundY(entity: EntityId): number | undefined {
      return readyWorld()?.get(entity)?.characterState?.groundY;
    },
    groundBelow(
      origin: Readonly<Vec3>,
      maxDistance: number,
      ignore: EntityId | null,
    ): number | null {
      const world = readyWorld();
      if (world === null) return null;
      queryOptions.exclude = ignore;
      const hit = world.resource("physics").raycast(origin, DOWN, maxDistance, queryOptions);
      return hit === null ? null : hit.point.y;
    },
  };
}
