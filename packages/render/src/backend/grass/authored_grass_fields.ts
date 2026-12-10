/**
 * Authored Grass Fields (REN-38; M21 contract §12.1, §12.2): one {@link GrassFieldSource} per
 * `grassField` Entity. Three-free.
 *
 * - A field is rebuilt when its size, density or position changes (the editor's grass brush
 *   writes `density.data`); a density grid whose length does not match its size and `cellM`
 *   reports TAE2025 once and the field is ignored until it changes again. A grid wider than
 *   `GRASS_MAX_GRID_EDGE` cells on a side is decoded at a coarser cell (`grass_grid_fit.ts`), so
 *   its texture fits the device.
 * - Ground heights: a field casts `CameraPhysics.groundBelow` for every sample when it is built,
 *   then {@link AuthoredGrassFields.refreshHeights} refreshes one sample row per Frame
 *   (round-robin over the fields), so ground colliders that arrive after the field are picked up.
 * - Fields are axis-aligned at their transform's position; the transform's rotation and scale do
 *   not apply.
 *
 * @module
 */

import { type EntityId, type EntityWith, getLogger } from "@toyart/core";
import "../../components.ts";
import type { CameraPhysics } from "../../render_plugin.ts";
import { visualFidelityErrors } from "../../visual_fidelity_errors.ts";
import type { GrassFieldParams, GrassFieldSource } from "./grass_field_source.ts";
import { decodeFittedGrassDensity } from "./grass_grid_fit.ts";
import { fillGrassHeights, GRASS_HEIGHT_SAMPLES } from "./grass_heights.ts";
import { grassFieldTiles } from "./grass_tiles.ts";

const log = getLogger("render");

/** Height above a field the ground casts start from, and their length, m. */
const CAST_ABOVE_M = 20;
const CAST_LENGTH_M = 40;

/** An authored field Entity. */
type FieldEntity = EntityWith<"transform" | "grassField">;

/** An authored field and the values its source was built from. */
interface AuthoredRecord {
  readonly entity: FieldEntity;
  /** The source built from the field's current values; null while it is invalid (TAE2025). */
  source: GrassFieldSource | null;
  data: string;
  sizeX: number;
  sizeZ: number;
  cellM: number;
  bladesPerM2: number;
  x: number;
  y: number;
  z: number;
  /** Height rows the first refresh cycle since the field was (re)built has not cast yet. */
  rowsLeft: number;
}

/** The authored Grass Fields of one backend (see the module doc). */
export class AuthoredGrassFields {
  readonly #physics: CameraPhysics | undefined;
  readonly #byId = new Map<EntityId, AuthoredRecord>();
  /** The records in insertion order, walked every Frame. */
  readonly #records: AuthoredRecord[] = [];
  #refreshField = 0;
  #refreshRow = 0;
  readonly #castOrigin = { x: 0, y: 0, z: 0 };
  /** The record of each live source (the round-robin refresh walks sources). */
  readonly #bySource = new Map<GrassFieldSource, AuthoredRecord>();
  #pendingRows = 0;
  #completedRows = 0;

  constructor(physics?: CameraPhysics) {
    this.#physics = physics;
  }

  /**
   * Height rows not filled yet over every field (the `grass-heights` Work Queue, M24 §3.4): a
   * field added or rebuilt counts every row until the round-robin refresh (or
   * {@link refreshAllHeights}) has cast each once. 0 without physics (nothing is ever cast).
   */
  get pendingRows(): number {
    return this.#pendingRows;
  }

  /** Rows of {@link pendingRows} filled since creation; never decreases. */
  get completedRows(): number {
    return this.#completedRows;
  }

  /** Sets the record's rows left, keeping the totals. */
  #setRowsLeft(record: AuthoredRecord, rows: number, filled: boolean): void {
    this.#pendingRows += rows - record.rowsLeft;
    if (filled) this.#completedRows += record.rowsLeft - rows;
    record.rowsLeft = rows;
  }

  /** Rows a newly built field waits for. */
  get #rowsPerField(): number {
    return this.#physics === undefined ? 0 : GRASS_HEIGHT_SAMPLES;
  }

  /** Tracks a new field Entity (built by the next {@link update}). */
  add(entity: FieldEntity): void {
    if (this.#byId.has(entity.id)) return;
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
      rowsLeft: 0,
    };
    this.#setRowsLeft(record, this.#rowsPerField, false);
    this.#byId.set(entity.id, record);
    this.#records.push(record);
  }

  /** Forgets a field Entity; true when it had a source (the source list changed). */
  remove(id: EntityId): boolean {
    const record = this.#byId.get(id);
    if (record === undefined) return false;
    this.#byId.delete(id);
    this.#records.splice(this.#records.indexOf(record), 1);
    this.#setRowsLeft(record, 0, false);
    if (record.source !== null) this.#bySource.delete(record.source);
    return record.source !== null;
  }

  /** Rebuilds changed fields and re-reads every field's params; true when a source changed. */
  update(): boolean {
    let changed = false;
    for (let i = 0; i < this.#records.length; i++) {
      const record = this.#records[i];
      if (hasChanged(record)) {
        this.#rebuild(record);
        changed = true;
      }
      if (record.source !== null) readParams(record.entity, record.source.params);
    }
    return changed;
  }

  /** Appends every live source to `out`, in insertion order. */
  collect(out: GrassFieldSource[]): void {
    for (const record of this.#records) if (record.source !== null) out.push(record.source);
  }

  /**
   * Refreshes one row of one field's ground heights, round-robin over `sources[0 … count)` (the
   * authored sources at the front of the source list).
   */
  refreshHeights(sources: readonly GrassFieldSource[], count: number): void {
    if (this.#physics === undefined || count <= 0) return;
    if (this.#refreshField >= count) this.#refreshField = 0;
    const source = sources[this.#refreshField];
    const row = this.#refreshRow;
    const heights = source.heights;
    const start = row * GRASS_HEIGHT_SAMPLES;
    let before = 0;
    for (let i = 0; i < GRASS_HEIGHT_SAMPLES; i++) before += heights[start + i] * (i + 1);
    this.#castRow(source, row);
    let after = 0;
    for (let i = 0; i < GRASS_HEIGHT_SAMPLES; i++) after += heights[start + i] * (i + 1);
    if (after !== before) source.heightsVersion++;
    const record = this.#bySource.get(source);
    if (record !== undefined && record.rowsLeft > 0) {
      this.#setRowsLeft(record, record.rowsLeft - 1, true);
    }
    this.#refreshRow = (row + 1) % GRASS_HEIGHT_SAMPLES;
    if (this.#refreshRow === 0) this.#refreshField++;
  }

  /**
   * Refreshes every row of every field in `sources[0 … count)` at once (a deterministic capture,
   * M21 §16): the round-robin refresh needs about 33 Frames per field, so two captures a few
   * Frames apart could see different rows. Every field's `heightsVersion` moves, so its heights
   * upload again; the round-robin position is kept.
   */
  refreshAllHeights(sources: readonly GrassFieldSource[], count: number): void {
    if (this.#physics === undefined) return;
    for (let field = 0; field < count; field++) {
      const source = sources[field];
      for (let row = 0; row < GRASS_HEIGHT_SAMPLES; row++) this.#castRow(source, row);
      source.heightsVersion++;
      const record = this.#bySource.get(source);
      if (record !== undefined) this.#setRowsLeft(record, 0, true);
    }
  }

  /** Forgets every field. */
  clear(): void {
    for (const record of this.#records) this.#setRowsLeft(record, 0, false);
    this.#byId.clear();
    this.#bySource.clear();
    this.#records.length = 0;
  }

  /**
   * Casts one row of a source's height samples (`fillGrassHeightRow`'s layout) without a sampler
   * closure or fractional call arguments, so the per-Frame refresh allocates nothing (I7).
   */
  #castRow(source: GrassFieldSource, row: number): void {
    const physics = this.#physics!;
    const last = GRASS_HEIGHT_SAMPLES - 1;
    const origin = this.#castOrigin;
    const left = source.centre.x - source.size.x / 2;
    origin.y = source.centre.y + CAST_ABOVE_M;
    origin.z = source.centre.z - source.size.y / 2 + (row / last) * source.size.y;
    const start = row * GRASS_HEIGHT_SAMPLES;
    for (let column = 0; column < GRASS_HEIGHT_SAMPLES; column++) {
      origin.x = left + (column / last) * source.size.x;
      const hit = physics.groundBelow(origin, CAST_LENGTH_M, null);
      source.heights[start + column] = hit === null ? 0 : hit - source.centre.y;
    }
  }

  #rebuild(record: AuthoredRecord): void {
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
    if (record.source !== null) this.#bySource.delete(record.source);
    const decoded = decodeFittedGrassDensity(field);
    if (!decoded.ok) {
      record.source = null;
      this.#setRowsLeft(record, 0, false); // ignored until it changes: no rows to fill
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
    readParams(entity, source.params);
    if (this.#physics !== undefined) {
      fillGrassHeights(source.heights, size, (x, z) => this.#groundAt(source, x, z));
    }
    record.source = source;
    this.#bySource.set(source, record);
    this.#setRowsLeft(record, this.#rowsPerField, false);
  }

  /** The ground below a field-local point, relative to the field's centre height, or null. */
  #groundAt(source: GrassFieldSource, localX: number, localZ: number): number | null {
    const origin = this.#castOrigin;
    origin.x = source.centre.x - source.size.x / 2 + localX;
    origin.y = source.centre.y + CAST_ABOVE_M;
    origin.z = source.centre.z - source.size.y / 2 + localZ;
    const hit = this.#physics?.groundBelow(origin, CAST_LENGTH_M, null) ?? null;
    return hit === null ? null : hit - source.centre.y;
  }
}

/** True when a field's size, density or position moved since its source was built. */
function hasChanged(record: AuthoredRecord): boolean {
  const field = record.entity.grassField;
  const position = record.entity.transform.position;
  return field.density.data !== record.data || field.size.x !== record.sizeX ||
    field.size.y !== record.sizeZ || field.density.cellM !== record.cellM ||
    field.bladesPerM2 !== record.bladesPerM2 || position.x !== record.x ||
    position.y !== record.y || position.z !== record.z;
}

/** Copies the values a draw reads (they change without a rebuild). */
function readParams(entity: FieldEntity, params: GrassFieldParams): void {
  const field = entity.grassField;
  params.bladeHeight = field.height;
  params.wind = field.wind;
  params.seed = field.seed;
  params.colorSlot = field.colorSlot;
}
