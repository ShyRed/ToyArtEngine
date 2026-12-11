/**
 * Open World Grass Fields (REN-38; M21 contract §12.2): one implicit {@link GrassFieldSource} per
 * Chunk held at full detail by a `criticalInput` Entity (Chunks in the low-detail ring grow no
 * blades), built from the Chunk's terrain Critical Data, whose `grass` material weight is the
 * density. A Chunk is rebuilt when its Critical Data revision changes. Three-free.
 *
 * @module
 */

import type { EntityId, TerrainField, World } from "@toyart/core";
import { criticalStoreOf } from "../generated/critical_job_input.ts";
import type { GrassFieldSource } from "./grass_field_source.ts";
import { fillGrassHeights, GRASS_HEIGHT_SAMPLES } from "./grass_heights.ts";
import { grassFieldTiles } from "./grass_tiles.ts";
import { OPEN_WORLD_CHUNK_M, terrainGrassGrid, terrainGroundSampler } from "./open_world_grass.ts";

/** Blades per m² of an Open World field at full grass weight (the `grassField` default). */
const OPEN_WORLD_BLADES_PER_M2 = 400;

/**
 * Segments of an Open World field's blades (M23 §6.6, TUNED): its 0.18 m blades show no third
 * segment's bend at the distances a wide Open World view shows them, and 3 triangles a blade
 * instead of 5 take two fifths off the field's largest triangle cost.
 */
export const OPEN_WORLD_BLADE_SEGMENTS = 2;

/** One Chunk with grass and the Entities that keep it. */
interface ChunkRecord {
  source: GrassFieldSource | null;
  revision: number;
  /** Entities with `criticalInput` that keep the Chunk in the set. */
  users: number;
}

/** The `criticalInput` marker fields a Chunk field reads. */
export interface ChunkMarker {
  readonly chunkX: number;
  readonly chunkZ: number;
  readonly detail?: string;
}

/** The Open World Grass Fields of one backend (see the module doc). */
export class ChunkGrassFields {
  readonly #chunks = new Map<string, ChunkRecord>();
  readonly #chunkOf = new Map<EntityId, string>();
  #storeRevision = -1;
  #dirty = false;

  /** A `criticalInput` Entity holds its Chunk (low detail holds none). */
  addUser(id: EntityId, marker: ChunkMarker): void {
    if (marker.detail === "low" || this.#chunkOf.has(id)) return;
    const key = `${marker.chunkX},${marker.chunkZ}`;
    this.#chunkOf.set(id, key);
    const record = this.#chunks.get(key);
    if (record !== undefined) record.users++;
    else {
      this.#chunks.set(key, { source: null, revision: -1, users: 1 });
      this.#dirty = true;
    }
  }

  /** The Entity lets its Chunk go; true when that dropped a source (the source list changed). */
  removeUser(id: EntityId): boolean {
    const key = this.#chunkOf.get(id);
    if (key === undefined) return false;
    this.#chunkOf.delete(id);
    const record = this.#chunks.get(key);
    if (record === undefined || --record.users > 0) return false;
    this.#chunks.delete(key);
    return record.source !== null;
  }

  /** Rebuilds the Chunks whose Critical Data changed; true when a source changed. */
  update(world: World): boolean {
    const store = criticalStoreOf(world);
    if (store === undefined || (!this.#dirty && store.revision === this.#storeRevision)) {
      return false;
    }
    this.#storeRevision = store.revision;
    this.#dirty = false;
    let changed = false;
    for (const [key, record] of this.#chunks) {
      const [x, z] = key.split(",").map(Number);
      const chunk = store.get({ x, z });
      const revision = chunk?.revision ?? -1;
      if (revision === record.revision) continue;
      record.revision = revision;
      const terrain = chunk?.outputs.find((step) => step.output.kind === "terrain")?.output;
      record.source = terrain?.kind === "terrain" ? chunkSource(key, x, z, terrain.data) : null;
      changed = true;
    }
    return changed;
  }

  /** Appends every live source to `out`. */
  collect(out: GrassFieldSource[]): void {
    for (const record of this.#chunks.values()) if (record.source !== null) out.push(record.source);
  }

  /** Forgets every Chunk. */
  clear(): void {
    this.#chunks.clear();
    this.#chunkOf.clear();
  }
}

/** The implicit field of one Chunk's terrain, or null when it grows no grass. */
function chunkSource(
  key: string,
  x: number,
  z: number,
  terrain: TerrainField,
): GrassFieldSource | null {
  const grid = terrainGrassGrid(terrain);
  if (grid === null) return null;
  const size = { x: OPEN_WORLD_CHUNK_M, y: OPEN_WORLD_CHUNK_M };
  const centre = { x: (x + 0.5) * OPEN_WORLD_CHUNK_M, y: 0, z: (z + 0.5) * OPEN_WORLD_CHUNK_M };
  return {
    key: `chunk:${key}`,
    centre,
    size,
    grid,
    tiles: grassFieldTiles(grid, centre.x, centre.z, size, OPEN_WORLD_BLADES_PER_M2),
    heights: fillGrassHeights(
      new Float32Array(GRASS_HEIGHT_SAMPLES * GRASS_HEIGHT_SAMPLES),
      size,
      terrainGroundSampler(terrain),
    ),
    heightsVersion: 0,
    bladeSegments: OPEN_WORLD_BLADE_SEGMENTS,
    params: {
      bladeHeight: 0.18,
      wind: 1,
      seed: (x * 73856093) ^ (z * 19349663),
      colorSlot: "felt-grass",
    },
  };
}
