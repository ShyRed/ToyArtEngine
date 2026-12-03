/**
 * Query hooks and the per-Tick comparison pass (M02 contract §4.7, §7.3): Entities get their
 * Rapier objects at the flush that adds their physics Components (also Entities spawned before
 * Rapier was ready: the hooks subscribe with `existing: "call"`), lose them at the flush that
 * removes them, and are compared with their slots every Tick in `physics.sync` (no dirty flags).
 *
 * A removal is "despawned" when the Entity left every Query (a despawn), "disabled" when it is
 * still alive (a physics Component was removed). The `characterController` hook also ensures
 * `characterIntent` and `characterState`, so both always exist.
 *
 * @module
 */

import type { Entity, Logger, Query, Unsubscribe, World } from "@toyart/core";
import type { PhysicsBackend } from "../backend/physics_backend.ts";
import { physicsErrors } from "../physics_errors.ts";
import type {} from "../components/character_intent.ts";
import type {} from "../components/character_state.ts";
import type {} from "../components/platform_path.ts";
import type {} from "./slot_record.ts";

/** The physics queries of one World (cached by the World, so every caller gets the same objects). */
export interface PhysicsQueries {
  readonly bodies: Query<"transform" | "rigidBody">;
  readonly statics: Query<"transform" | "collider">;
  readonly characters: Query<"transform" | "characterController">;
  readonly joints: Query<"rigidBody" | "joint">;
  readonly platforms: Query<"transform" | "platformPath">;
  /** Every Entity with a transform: an Entity outside it during a removed hook is being despawned. */
  readonly transforms: Query<"transform">;
}

/** Resolve (or fetch the cached) physics queries of `world`. */
export function physicsQueries(world: World): PhysicsQueries {
  return {
    bodies: world.query({ with: ["transform", "rigidBody"] }),
    statics: world.query({ with: ["transform", "collider"], without: ["rigidBody"] }),
    characters: world.query({ with: ["transform", "characterController"] }),
    joints: world.query({ with: ["rigidBody", "joint"] }),
    platforms: world.query({ with: ["transform", "platformPath"] }),
    transforms: world.query({ with: ["transform"] }),
  };
}

/** Number of Entities physics builds something for (reset() refuses while any exist). */
export function physicsEntityCount(queries: PhysicsQueries): number {
  return queries.bodies.size + queries.statics.size + queries.characters.size;
}

/** Where the hooks add the time spent on streamed Entities (M13 §8.2), ms. */
export interface StreamedColliderTiming {
  streamedColliderPendingMs: number;
}

/** True when an Entity carries the engine's `streamedChunk` Component (an Open World Chunk's runtime Entity). */
function isStreamed(entity: Entity): boolean {
  return (entity as { readonly streamedChunk?: unknown }).streamedChunk !== undefined;
}

/**
 * Subscribe the body hooks of §4.7 (and the TAE6103 hooks) on `world` for `backend`. Returns one
 * function that unsubscribes them all (Plugin disposer). Since M13, the time the hooks spend on
 * Entities with `streamedChunk` is added to `timing` (wall clock; budget diagnostics only).
 */
export function subscribeBodyHooks(
  world: World,
  backend: PhysicsBackend,
  log: Logger,
  timing?: StreamedColliderTiming,
): Unsubscribe {
  const queries = physicsQueries(world);
  const { bodies, statics, characters, transforms } = queries;
  const unsubscribers: Unsubscribe[] = [];
  /** Streamed Entities with physics objects, so their removal is timed after the marker left. */
  const streamed = new Set<number>();
  const sync = (entity: Entity): void => {
    if (timing === undefined || !(isStreamed(entity) || streamed.has(entity.id))) {
      backend.syncEntity(entity);
      return;
    }
    const started = performance.now();
    backend.syncEntity(entity);
    streamed.add(entity.id);
    timing.streamedColliderPendingMs += performance.now() - started;
  };
  const remove = (entity: Entity, alive: boolean): void => {
    if (timing === undefined || !streamed.delete(entity.id)) {
      backend.removeEntity(entity.id, alive);
      return;
    }
    const started = performance.now();
    backend.removeEntity(entity.id, alive);
    timing.streamedColliderPendingMs += performance.now() - started;
  };
  const added = (entity: Entity): void => sync(entity);
  const removed = (entity: Entity): void => {
    const alive = transforms.has(entity);
    if (alive && (bodies.has(entity) || statics.has(entity) || characters.has(entity))) {
      sync(entity);
    } else {
      remove(entity, alive);
    }
  };
  unsubscribers.push(
    bodies.onEntityAdded(added),
    bodies.onEntityRemoved(removed),
    statics.onEntityAdded(added),
    statics.onEntityRemoved(removed),
    characters.onEntityAdded((entity) => {
      world.ensure(entity, "characterIntent");
      world.ensure(entity, "characterState");
      sync(entity);
    }),
    characters.onEntityRemoved(removed),
    queries.joints.onEntityAdded((entity) => {
      if (bodies.has(entity)) backend.syncEntity(entity);
    }),
  );
  const reported = new Set<number>();
  for (const component of ["rigidBody", "collider", "characterController"] as const) {
    const orphans = world.query({ with: [component], without: ["transform"] });
    unsubscribers.push(orphans.onEntityAdded((entity) => {
      if (reported.has(entity.id)) return;
      reported.add(entity.id);
      log.error(physicsErrors.physicsWithoutTransform({ entity: entity.id, component }));
    }));
  }
  return () => {
    for (const unsubscribe of unsubscribers) unsubscribe();
  };
}

/** Compare every physics Entity with its slot (bodies, static colliders, characters), in query order. */
export function syncAllEntities(queries: PhysicsQueries, backend: PhysicsBackend): void {
  const bodies = queries.bodies.entities;
  for (let i = 0; i < bodies.length; i++) backend.syncEntity(bodies[i]);
  const statics = queries.statics.entities;
  for (let i = 0; i < statics.length; i++) backend.syncEntity(statics[i]);
  const characters = queries.characters.entities;
  for (let i = 0; i < characters.length; i++) backend.syncEntity(characters[i]);
}
