/**
 * The Resource `spatialIndex` and the postTick System `world.spatialIndex` (WLD-13, M10 contract
 * §7.2): every root Entity (no `parent`) with `networked` or `netEntity` and a `transform` is kept
 * in the index at its position; Entities that lost them, gained a parent or despawned leave it.
 *
 * `networked` and `netEntity` belong to `@toyart/net`, which this package does not import: they are
 * reached by name, and a Game without them (no net Plugins) has an empty index and a System that
 * returns at once. The steady state allocates nothing (an alloc gate covers it).
 *
 * @module
 */

import {
  type ComponentName,
  defineResource,
  defineSystem,
  type Entity,
  type EntityId,
  type Query,
  type ResourceDefinition,
  type World,
} from "@toyart/core";
import { CHUNK_KEY_LIMIT, CHUNK_SIZE_M } from "../chunks/chunk_key.ts";
import { SpatialIndex } from "./spatial_index.ts";

/** The Components that put a root Entity into the index (by name). */
export const SPATIAL_INDEX_COMPONENTS: readonly string[] = Object.freeze([
  "networked",
  "netEntity",
]);

/** Resource "spatialIndex": a {@link SpatialIndex} kept up to date by the System `world.spatialIndex`. */
export const SpatialIndexResource: ResourceDefinition<"spatialIndex", SpatialIndex> =
  defineResource(
    "spatialIndex",
    {
      doc:
        "Every root Entity with networked or netEntity by position (cells and Chunks), kept up to date in postTick by world.spatialIndex.",
      create: () => new SpatialIndex(),
    },
  );

/** Positions beyond this (m) are outside the Chunk Key range and are not indexed. */
const MAX_INDEXED_COORDINATE = CHUNK_KEY_LIMIT * CHUNK_SIZE_M;

/** Per-World tracking: the queries (null until the first run, empty when nothing is registered). */
interface Tracking {
  readonly queries: readonly Query<ComponentName>[];
  readonly keep: (entity: EntityId) => boolean;
}

const trackingByWorld = new WeakMap<World, Tracking>();

/** The `world.spatialIndex` System (registered by the world Plugin under the key `spatialIndex`). */
export const spatialIndexSystem = defineSystem({
  phase: "postTick",
  doc:
    "Keeps the spatialIndex Resource in step with every root Entity that has networked or netEntity.",
  // After physics wrote this Tick's poses.
  after: ["physicsWriteback"],
  run(world) {
    const tracking = trackingOf(world);
    const queries = tracking.queries;
    if (queries.length === 0) return;
    const index = world.resource("spatialIndex");
    for (let q = 0; q < queries.length; q++) {
      const entities = queries[q].entities;
      for (let i = 0; i < entities.length; i++) {
        const entity = entities[i];
        if (indexable(entity)) index.set(entity.id, entity.transform!.position);
      }
    }
    if (index.size > 0) index.retainWhere(tracking.keep);
  },
});

/** Root Entities with a finite position inside the Chunk Key range. */
function indexable(entity: Entity): boolean {
  if (entity.parent !== undefined) return false;
  const position = entity.transform?.position;
  return position !== undefined &&
    Math.abs(position.x) < MAX_INDEXED_COORDINATE &&
    Math.abs(position.z) < MAX_INDEXED_COORDINATE &&
    Number.isFinite(position.y);
}

function trackingOf(world: World): Tracking {
  let tracking = trackingByWorld.get(world);
  if (tracking !== undefined) return tracking;
  const queries: Query<ComponentName>[] = [];
  for (const name of SPATIAL_INDEX_COMPONENTS) {
    if (world.registry.component(name) === undefined) continue;
    queries.push(world.query({ with: [name as ComponentName, "transform"] }));
  }
  tracking = {
    queries,
    keep: (id) => {
      const entity = world.get(id);
      if (entity === undefined || !indexable(entity)) return false;
      for (let q = 0; q < queries.length; q++) if (queries[q].has(entity)) return true;
      return false;
    },
  };
  trackingByWorld.set(world, tracking);
  return tracking;
}

declare module "@toyart/core" {
  interface ResourceTypes {
    spatialIndex: SpatialIndex;
  }
}
