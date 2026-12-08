/**
 * The Grass Fields of the current Level (REN-38; M21 contract §12.1, §12.2): authored `grassField`
 * Entities and, in an Open World, one implicit field per Chunk built at full detail. Three-free;
 * `grass_renderer.ts` gives every source its draw.
 *
 * - An authored field is rebuilt when its size, density or position changes (the editor's grass
 *   brush writes `density.data`); a density grid whose length does not match its size and
 *   `cellM` reports TAE2025 once and the field is ignored until it changes again.
 * - Ground heights: an authored field casts `CameraPhysics.groundBelow` for every sample when it
 *   is built and then refreshes one sample row per Frame (round-robin over the fields), so ground
 *   colliders that arrive after the field are picked up; an Open World field takes its Chunk's
 *   terrain.
 * - Fields are axis-aligned at their transform's position; the transform's rotation and scale do
 *   not apply.
 *
 * @module
 */

import {
  type EntityId,
  type EntityWith,
  getLogger,
  type TerrainField,
  type Unsubscribe,
  type World,
} from "@toyart/core";
import "../../components.ts";
import { decodeGrassDensity, type GrassDensityGrid } from "../../grass/grass_density.ts";
import type { CameraPhysics } from "../../render_plugin.ts";
import { visualFidelityErrors } from "../../visual_fidelity_errors.ts";
import { criticalStoreOf } from "../generated/critical_job_input.ts";
import { fillGrassHeightRow, fillGrassHeights, GRASS_HEIGHT_SAMPLES } from "./grass_heights.ts";
import { type GrassFieldTiles, grassFieldTiles } from "./grass_tiles.ts";
import { OPEN_WORLD_CHUNK_M, terrainGrassGrid, terrainGroundSampler } from "./open_world_grass.ts";

const log = getLogger("render");

/** Height above a field the ground casts start from, and their length, m. */
const CAST_ABOVE_M = 20;
const CAST_LENGTH_M = 40;

/** The field values a draw reads. */
export interface GrassFieldParams {
  bladeHeight: number;
  wind: number;
  seed: number;
  colorSlot: string;
}

/** One field as the renderer sees it. */
export interface GrassFieldSource {
  /** `entity:<id>` or `chunk:<x>,<z>`. */
  readonly key: string;
  /** World position of the field's centre (y: the height the ground heights are relative to). */
  readonly centre: { readonly x: number; readonly y: number; readonly z: number };
  readonly size: { readonly x: number; readonly y: number };
  readonly grid: GrassDensityGrid;
  readonly tiles: GrassFieldTiles;
  /** `GRASS_HEIGHT_SAMPLES²` ground heights relative to `centre.y`. */
  readonly heights: Float32Array;
  /** Bumps whenever `heights` changes. */
  heightsVersion: number;
  readonly params: GrassFieldParams;
}

/** An authored field Entity. */
type FieldEntity = EntityWith<"transform" | "grassField">;

interface AuthoredRecord {
  readonly entity: FieldEntity;
  /** The source built from the field's current values; null while it is invalid (TAE2025). */
  source: GrassFieldSource | null;
  /** The values the source (or the failure) was built from. */
  data: string;
  sizeX: number;
  sizeZ: number;
  cellM: number;
  bladesPerM2: number;
  x: number;
  y: number;
  z: number;
}

interface ChunkRecord {
  source: GrassFieldSource | null;
  revision: number;
  /** Entities with `criticalInput` that keep the Chunk in the set. */
  users: number;
}

/** The Grass Field sources of one backend (see the module doc). */
export class GrassFieldSources {
  /** Every live source (authored first, then Open World Chunks). Rebuilt on changes only. */
  readonly list: GrassFieldSource[] = [];
  /** Bumps whenever {@link list} changes. */
  version = 0;
  readonly #world: World;
  readonly #physics: CameraPhysics | undefined;
  readonly #authored = new Map<EntityId, AuthoredRecord>();
  /** The values of `#authored`, walked every Frame. */
  readonly #authoredList: AuthoredRecord[] = [];
  /** Authored sources at the front of {@link list}. */
  #authoredSources = 0;
  readonly #chunks = new Map<string, ChunkRecord>();
  readonly #chunkOf = new Map<EntityId, string>();
  readonly #unsubscribe: Unsubscribe[] = [];
  #storeRevision = -1;
  #chunksDirty = false;
  #refreshField = 0;
  #refreshRow = 0;
  readonly #castOrigin = { x: 0, y: 0, z: 0 };

  constructor(world: World, physics?: CameraPhysics) {
    this.#world = world;
    this.#physics = physics;
  }

  /** Subscribes to `grassField` Entities and, when registered, to `criticalInput` Entities. */
  start(): void {
    const fields = this.#world.query({ with: ["transform", "grassField"] });
    this.#unsubscribe.push(
      fields.onEntityAdded((entity) => this.#addAuthored(entity)),
      fields.onEntityRemoved((entity) => this.#removeAuthored(entity.id)),
    );
    if (this.#world.registry.component("criticalInput") === undefined) return;
    const chunks = this.#world.query({ with: ["criticalInput"] });
    this.#unsubscribe.push(
      chunks.onEntityAdded((entity) => this.#addChunkUser(entity.id, entity.criticalInput)),
      chunks.onEntityRemoved((entity) => this.#removeChunkUser(entity.id)),
    );
  }

  /** Once per Frame: rebuilds changed fields and refreshes one row of ground heights. */
  update(): void {
    let changed = false;
    for (let i = 0; i < this.#authoredList.length; i++) {
      const record = this.#authoredList[i];
      if (this.#authoredChanged(record)) {
        this.#rebuildAuthored(record);
        changed = true;
      }
      if (record.source !== null) this.#readParams(record.entity, record.source.params);
    }
    const store = criticalStoreOf(this.#world);
    if (store !== undefined && (this.#chunksDirty || store.revision !== this.#storeRevision)) {
      this.#storeRevision = store.revision;
      this.#chunksDirty = false;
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
    }
    if (changed) this.#rebuildList();
    this.#refreshHeights();
  }

  /** Stops listening and forgets every source. */
  dispose(): void {
    for (const unsubscribe of this.#unsubscribe) unsubscribe();
    this.#unsubscribe.length = 0;
    this.#authored.clear();
    this.#authoredList.length = 0;
    this.#authoredSources = 0;
    this.#chunks.clear();
    this.#chunkOf.clear();
    this.list.length = 0;
    this.version++;
  }

  #addAuthored(entity: FieldEntity): void {
    if (this.#authored.has(entity.id)) return;
    const record: AuthoredRecord = {
      entity,
      source: null,
      data: "\u0000", // never a real value: the first update builds the field
      sizeX: 0,
      sizeZ: 0,
      cellM: 0,
      bladesPerM2: 0,
      x: 0,
      y: 0,
      z: 0,
    };
    this.#authored.set(entity.id, record);
    this.#authoredList.push(record);
  }

  #removeAuthored(id: EntityId): void {
    const record = this.#authored.get(id);
    if (record === undefined) return;
    this.#authored.delete(id);
    this.#authoredList.splice(this.#authoredList.indexOf(record), 1);
    if (record.source !== null) this.#rebuildList();
  }

  #authoredChanged(record: AuthoredRecord): boolean {
    const field = record.entity.grassField;
    const position = record.entity.transform.position;
    return field.density.data !== record.data || field.size.x !== record.sizeX ||
      field.size.y !== record.sizeZ || field.density.cellM !== record.cellM ||
      field.bladesPerM2 !== record.bladesPerM2 || position.x !== record.x ||
      position.y !== record.y || position.z !== record.z;
  }

  #rebuildAuthored(record: AuthoredRecord): void {
    const { entity } = record;
    const field = entity.grassField;
    const position = entity.transform.position;
    record.data = field.density.data;
    record.sizeX = field.size.x;
    record.sizeZ = field.size.y;
    record.cellM = field.density.cellM;
    record.bladesPerM2 = field.bladesPerM2;
    record.x = position.x;
    record.y = position.y;
    record.z = position.z;
    const decoded = decodeGrassDensity(field);
    if (!decoded.ok) {
      record.source = null;
      log.error(visualFidelityErrors.invalidGrassDensity({
        entity: entity.id,
        expectedBytes: decoded.expectedBytes,
        actualBytes: decoded.actualBytes,
      }));
      return;
    }
    const size = { x: field.size.x, y: field.size.y };
    const source: GrassFieldSource = {
      key: `entity:${entity.id}`,
      centre: { x: position.x, y: position.y, z: position.z },
      size,
      grid: decoded.grid,
      tiles: grassFieldTiles(decoded.grid, position.x, position.z, size, field.bladesPerM2),
      heights: new Float32Array(GRASS_HEIGHT_SAMPLES * GRASS_HEIGHT_SAMPLES),
      heightsVersion: 0,
      params: { bladeHeight: 0, wind: 0, seed: 0, colorSlot: "" },
    };
    this.#readParams(entity, source.params);
    if (this.#physics !== undefined) {
      fillGrassHeights(source.heights, size, (x, z) => this.#groundAt(source, x, z));
    }
    record.source = source;
  }

  #readParams(entity: FieldEntity, params: GrassFieldParams): void {
    const field = entity.grassField;
    params.bladeHeight = field.height;
    params.wind = field.wind;
    params.seed = field.seed;
    params.colorSlot = field.colorSlot;
  }

  #groundAt(source: GrassFieldSource, localX: number, localZ: number): number | null {
    const origin = this.#castOrigin;
    origin.x = source.centre.x - source.size.x / 2 + localX;
    origin.y = source.centre.y + CAST_ABOVE_M;
    origin.z = source.centre.z - source.size.y / 2 + localZ;
    const hit = this.#physics?.groundBelow(origin, CAST_LENGTH_M, null) ?? null;
    return hit === null ? null : hit - source.centre.y;
  }

  /** One row of one authored field per Frame, round-robin. */
  #refreshHeights(): void {
    if (this.#physics === undefined) return;
    const authored = this.#authoredSources;
    if (authored <= 0) return;
    if (this.#refreshField >= authored) this.#refreshField = 0;
    const source = this.list[this.#refreshField];
    const row = this.#refreshRow;
    const heights = source.heights;
    const start = row * GRASS_HEIGHT_SAMPLES;
    let before = 0;
    for (let i = 0; i < GRASS_HEIGHT_SAMPLES; i++) before += heights[start + i] * (i + 1);
    fillGrassHeightRow(heights, row, source.size, (x, z) => this.#groundAt(source, x, z));
    let after = 0;
    for (let i = 0; i < GRASS_HEIGHT_SAMPLES; i++) after += heights[start + i] * (i + 1);
    if (after !== before) source.heightsVersion++;
    this.#refreshRow = (row + 1) % GRASS_HEIGHT_SAMPLES;
    if (this.#refreshRow === 0) this.#refreshField++;
  }

  #addChunkUser(
    id: EntityId,
    marker: { readonly chunkX: number; readonly chunkZ: number; readonly detail?: string },
  ): void {
    if (marker.detail === "low" || this.#chunkOf.has(id)) return;
    const key = `${marker.chunkX},${marker.chunkZ}`;
    this.#chunkOf.set(id, key);
    const record = this.#chunks.get(key);
    if (record !== undefined) record.users++;
    else {
      this.#chunks.set(key, { source: null, revision: -1, users: 1 });
      this.#chunksDirty = true;
    }
  }

  #removeChunkUser(id: EntityId): void {
    const key = this.#chunkOf.get(id);
    if (key === undefined) return;
    this.#chunkOf.delete(id);
    const record = this.#chunks.get(key);
    if (record === undefined || --record.users > 0) return;
    this.#chunks.delete(key);
    if (record.source !== null) this.#rebuildList();
  }

  #rebuildList(): void {
    this.list.length = 0;
    for (const record of this.#authoredList) {
      if (record.source !== null) this.list.push(record.source);
    }
    this.#authoredSources = this.list.length;
    for (const record of this.#chunks.values()) {
      if (record.source !== null) this.list.push(record.source);
    }
    this.version++;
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
    params: {
      bladeHeight: 0.18,
      wind: 1,
      seed: (x * 73856093) ^ (z * 19349663),
      colorSlot: "felt-grass",
    },
  };
}

/** Blades per m² of an Open World field at full grass weight (the `grassField` default). */
const OPEN_WORLD_BLADES_PER_M2 = 400;
