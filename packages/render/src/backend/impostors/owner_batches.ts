/**
 * Owner Batches (PERF-15; M23 contract §4, ADR 0142): the near Impostor owners of one species, one
 * part and one 64 m cell share one instanced draw (`owner_batch.ts`), with their fade and hidden
 * flag as per-instance `ownerState`. `GeneratedDrawables` hands every placement of an Impostor
 * owner here instead of to the per-owner instanced draws or the Static Batches.
 *
 * - Key: `${species}|${meshKey}|${part}|${cellX},${cellZ}`; the cell is the owner's World
 *   position, the mesh key the species-scoped mesh (`acquireMesh`), so owners of one species share
 *   one mesh entry and one geometry.
 * - The Owner Index (`owner_index.ts`) maps each owner to its slots and follows every swap, so
 *   {@link OwnerBatches.setOwnerState} reaches an owner's instances without a scene walk.
 * - Each Frame {@link OwnerBatches.sync} places the batches at their cell corner minus the
 *   Floating Origin, rewrites the matrices of owners that moved (an owner that crossed a cell
 *   moves to the other cell's batch), applies `hidden` and editor hiding, recomputes changed
 *   bounding spheres, frees batches empty for `IMPOSTOR_BATCH_IDLE_FRAMES` and flushes what it
 *   changed (so instances, moves and hiding upload even when no Impostor owner is tracked).
 * - The Impostor renderer then writes each owner's state and calls {@link OwnerBatches.flush},
 *   which uploads only the changed `ownerState` ranges. Neither allocates.
 * - {@link OwnerBatches.speciesMeshes} gives the Impostor baker one owner's meshes of a species,
 *   built apart from the batches (`owner_species_meshes.ts`).
 *
 * @module
 */

import type { EntityId, Vec3, World } from "@toyart/core";
import type { MutableOwnerBatchStats } from "../../impostors/impostor_types.ts";
import type { GeneratedMeshCache, MeshEntry } from "../generated/generated_mesh_cache.ts";
import type { GeneratedOwner, GeneratedPlacement } from "../generated/generated_types.ts";
import type { ReadyPlacement } from "../generated/instanced_batches.ts";
import { composeMatrix, multiplyMatrices, TRANSFORM_FLOATS } from "../generated/instance_data.ts";
import { writeYawScaleMatrix } from "../generated/instance_data.ts";
import { NO_FADE_PHASE } from "../generated/generated_vertex.ts";
import { differsFromBaked, writeBaked } from "../generated/static_owner_draws.ts";
import type { Any } from "../grass/grass_material.ts";
import type { GeneratedMaterialSource } from "../materials/toy_materials.ts";
import type { Mesh, Object3D } from "../three_types.ts";
import { IMPOSTOR_BATCH_CELL_M, IMPOSTOR_BATCH_IDLE_FRAMES } from "./impostor_batches.ts";
import {
  addInstance,
  createOwnerBatch,
  disposeOwnerBatch,
  OWNER_BATCH_USER_DATA,
  type OwnerBatch,
  type OwnerBatchContext,
  removeInstance,
  uploadOwnerBatch,
  writeInstanceMatrix,
  writeOwnerState,
} from "./owner_batch.ts";
import { OwnerIndex } from "./owner_index.ts";
import { SpeciesMeshes } from "./owner_species_meshes.ts";

/** One placement of an Impostor owner whose species mesh is colored (M23 §4.2). */
export type PlacedMesh = ReadyPlacement;

/** What {@link OwnerBatches} needs from the backend. */
export interface OwnerBatchesContext {
  readonly three: Any;
  readonly world: World;
  readonly scene: Any;
  readonly materials: GeneratedMaterialSource;
  readonly cache: GeneratedMeshCache;
}

/** An owner with slots. */
interface OwnerRecord {
  readonly owner: GeneratedOwner;
  readonly species: string;
  readonly placements: readonly PlacedMesh[];
  /** The transform the matrices were written with (`writeBaked`). */
  readonly baked: Float64Array;
  cellX: number;
  cellZ: number;
  /** Per slot (in Owner Index order): placement index, instance index. */
  readonly sources: number[];
  /** The fade and hidden flag last set by {@link OwnerBatches.setOwnerState}. */
  fade: number;
  hidden: boolean;
  /** `hidden` (Component) or hidden by the editor, from the last sync. */
  baseHidden: boolean;
}

/** The cell index of a World coordinate. */
function cellOf(value: number): number {
  return Math.floor(value / IMPOSTOR_BATCH_CELL_M);
}

/** The owner-free part of a placement's mesh key (`entity:<id>@<rev>/<key>` → `<key>`). */
function placedKey(meshKey: string): string {
  const slash = meshKey.indexOf("/");
  return slash < 0 ? meshKey : meshKey.slice(slash + 1);
}

/** Owner Batches of one backend (see the module doc). */
export class OwnerBatches {
  readonly #context: OwnerBatchesContext;
  readonly #batchContext: OwnerBatchContext;
  readonly #batches = new Map<string, OwnerBatch>();
  readonly #list: OwnerBatch[] = [];
  readonly #index = new OwnerIndex<OwnerBatch>();
  readonly #records = new Map<EntityId, OwnerRecord>();
  readonly #recordList: OwnerRecord[] = [];
  /** Species-scoped mesh entries by key, while some owner, batch or bake mesh holds them. */
  readonly #entries = new Map<string, MeshEntry>();
  /**
   * Batches with state writes since the last flush: the first `#dirtyCount` slots. A count, not
   * `length = 0`, which would free the backing store and make the next Frame's push allocate.
   */
  readonly #dirty: (OwnerBatch | null)[] = [];
  #dirtyCount = 0;
  readonly #species: SpeciesMeshes;
  #editorHidden: ReadonlySet<EntityId> = new Set();
  readonly #owner = new Float64Array(16);
  readonly #local = new Float64Array(16);
  readonly #matrix = new Float64Array(16);
  readonly #instance = { matrix: this.#matrix, tintL: 0, tintHue: 0, phase: 0 };

  constructor(context: OwnerBatchesContext) {
    this.#context = context;
    this.#batchContext = context;
    this.#species = new SpeciesMeshes({
      three: context.three,
      materials: context.materials,
      acquire: (entry) => this.#retain(entry),
      release: (entry) => this.releaseMesh(entry),
    });
  }

  /**
   * The species-scoped mesh entry of an Impostor owner's placement: owners of one species share it
   * (one geometry, one coloring). The key adds the parts' vertex counts to the species, so a new
   * mesh LOD gets an entry of its own. `releaseMesh` it, or hand it over with `setOwner`.
   */
  acquireMesh(species: string, placement: GeneratedPlacement): MeshEntry {
    const counts = placement.mesh.parts.map((part) => part.positions.length / 3).join(",");
    const key = `${species}|${placedKey(placement.meshKey)}|${counts}`;
    const known = this.#entries.get(key);
    if (known !== undefined) return this.#retain(known);
    const entry = this.#context.cache.acquire(key, placement.mesh);
    this.#entries.set(key, entry);
    return entry;
  }

  /** Gives back an entry of {@link acquireMesh}. */
  releaseMesh(entry: MeshEntry): void {
    this.#context.cache.release(entry);
    if (entry.users <= 0) this.#entries.delete(entry.key);
  }

  /** Adds or replaces the owner's placements (all parts); old slots are released first. */
  setOwner(owner: GeneratedOwner, species: string, placements: readonly PlacedMesh[]): void {
    const old = this.#records.get(owner.id);
    if (old !== undefined) this.#drop(old);
    if (placements.length === 0) return;
    const position = owner.transform.position;
    const record: OwnerRecord = {
      owner,
      species,
      placements,
      baked: new Float64Array(10),
      cellX: cellOf(position.x),
      cellZ: cellOf(position.z),
      sources: [],
      fade: old?.fade ?? 0,
      hidden: old?.hidden ?? false,
      baseHidden: this.#baseHidden(owner),
    };
    writeBaked(owner.transform, record.baked);
    this.#records.set(owner.id, record);
    this.#recordList.push(record);
    this.#addSlots(record);
    this.#species.invalidate(species);
  }

  /** Removes the owner's instances and gives its mesh entries back. */
  removeOwner(owner: EntityId): void {
    const record = this.#records.get(owner);
    if (record !== undefined) this.#drop(record);
  }

  /** True when the owner has instances. */
  has(owner: EntityId): boolean {
    return this.#index.has(owner);
  }

  /**
   * True when the owner has instances of `species`: after a Recipe or seed change its old
   * species' instances stay until the new content lands, and they are not the new species' meshes.
   */
  drawsSpecies(owner: EntityId, species: string): boolean {
    const record = this.#records.get(owner);
    return record !== undefined && record.species === species && this.#index.has(owner);
  }

  /** The Entities the editor hides (a live set, read every sync). */
  setEditorHidden(hidden: ReadonlySet<EntityId>): void {
    this.#editorHidden = hidden;
  }

  /**
   * Per Frame: fade (0..1, 1 = card covers) and hidden for one owner. An owner hidden by its
   * Component or the editor stays hidden. Allocation-free.
   */
  setOwnerState(owner: EntityId, fade: number, hidden: boolean): void {
    const record = this.#records.get(owner);
    if (record === undefined) return;
    record.fade = fade;
    record.hidden = hidden;
    this.#writeState(record);
  }

  /** Per Frame after the state writes: uploads only the changed ranges (`addUpdateRange`). */
  flush(): void {
    const dirty = this.#dirty;
    for (let i = 0; i < this.#dirtyCount; i++) {
      const batch = dirty[i]!;
      dirty[i] = null;
      batch.queued = false;
      uploadOwnerBatch(batch);
    }
    this.#dirtyCount = 0;
  }

  /**
   * Per Frame (generated content's sync): places the batches, follows moved owners and hiding,
   * recomputes changed bounds, frees long-idle batches and flushes the changes. Allocation-free
   * when nothing moved.
   */
  sync(origin: Readonly<Vec3>): void {
    const records = this.#recordList;
    for (let r = 0; r < records.length; r++) {
      const record = records[r];
      if (differsFromBaked(record.owner.transform, record.baked)) this.#moved(record);
      const baseHidden = this.#baseHidden(record.owner);
      if (baseHidden !== record.baseHidden) {
        record.baseHidden = baseHidden;
        this.#writeState(record);
      }
    }
    const list = this.#list;
    for (let b = list.length - 1; b >= 0; b--) {
      const batch = list[b];
      if (batch.count === 0 && ++batch.idleFrames >= IMPOSTOR_BATCH_IDLE_FRAMES) {
        this.#disposeBatch(batch, b);
        continue;
      }
      const mesh = batch.mesh;
      mesh.position.set(
        batch.cellX * IMPOSTOR_BATCH_CELL_M - origin.x,
        -origin.y,
        batch.cellZ * IMPOSTOR_BATCH_CELL_M - origin.z,
      );
      if (batch.boundsDirty) {
        batch.boundsDirty = false;
        mesh.computeBoundingSphere();
      }
      if (batch.fullUpload) this.#queue(batch);
    }
    // Structural changes, moves and hiding upload here, whether or not the Impostor renderer
    // writes states this Frame (it flushes its own writes again).
    this.flush();
  }

  /** The meshes of a species (for the Impostor baker), empty when none is drawn. */
  speciesMeshes(species: string): readonly Mesh[] {
    for (let r = 0; r < this.#recordList.length; r++) {
      const record = this.#recordList[r];
      if (record.species === species) return this.#species.meshesOf(species, record);
    }
    return [];
  }

  /**
   * Holds the species' meshes of {@link speciesMeshes} while a bake draws copies of them (they
   * share geometry and materials): an owner change meanwhile frees them only when the returned
   * function lets go (M23 §9.3).
   */
  holdSpeciesMeshes(species: string): () => void {
    return this.#species.hold(species);
  }

  /** The Entity drawn by instance `instanceId` of `mesh`, or null (also for a hidden instance). */
  ownerAt(mesh: Mesh | Object3D, instanceId: number): EntityId | null {
    const batch = (mesh.userData as Record<string, unknown>)[OWNER_BATCH_USER_DATA] as
      | OwnerBatch
      | undefined;
    if (batch === undefined || batch.mesh !== mesh) return null;
    if (!(instanceId >= 0 && instanceId < batch.count)) return null;
    const record = this.#records.get(batch.owners[instanceId]);
    if (record === undefined || record.hidden || record.baseHidden) return null;
    return record.owner.id;
  }

  /** Every batch drawing something, as a picking candidate resolved per instance (`ownerAt`). */
  *pickCandidates(): IterableIterator<{
    readonly id: EntityId;
    readonly object: Object3D;
    readonly ownerAt: (object: Object3D, instanceId: number) => EntityId | null;
  }> {
    const ownerAt = (object: Object3D, instanceId: number) => this.ownerAt(object, instanceId);
    for (const batch of this.#list) {
      if (batch.count > 0) yield { id: batch.owners[0], object: batch.mesh, ownerAt };
    }
  }

  /** Writes `RenderStats.owners` (§4.7). Allocation-free. */
  writeStats(out: MutableOwnerBatchStats): void {
    let drawn = 0;
    const records = this.#recordList;
    for (let r = 0; r < records.length; r++) {
      const record = records[r];
      if (record.fade < 1 && !record.hidden && !record.baseHidden) drawn++;
    }
    out.batches = this.#list.length;
    out.owners = records.length;
    out.drawnOwners = drawn;
  }

  /** Removes every batch, bake mesh and owner. */
  dispose(): void {
    for (const record of [...this.#recordList]) this.#drop(record);
    for (let b = this.#list.length - 1; b >= 0; b--) this.#disposeBatch(this.#list[b], b);
    this.#species.dispose();
    this.#dirty.length = 0;
    this.#dirtyCount = 0;
  }

  #retain(entry: MeshEntry): MeshEntry {
    return this.#context.cache.acquire(entry.key, entry.mesh);
  }

  #baseHidden(owner: GeneratedOwner): boolean {
    return this.#context.world.has(owner, "hidden") || this.#editorHidden.has(owner.id);
  }

  /** Writes the record's state into its slots and queues the batches that changed. */
  #writeState(record: OwnerRecord): void {
    const hidden = record.hidden || record.baseHidden ? 1 : 0;
    const slots = this.#index.slotsOf(record.owner.id);
    for (let s = 0; s < slots.length; s++) {
      const slot = slots[s];
      if (writeOwnerState(slot.batch, slot.index, record.fade, hidden)) this.#queue(slot.batch);
    }
  }

  #queue(batch: OwnerBatch): void {
    if (batch.queued) return;
    batch.queued = true;
    this.#dirty[this.#dirtyCount++] = batch;
  }

  /** Adds one slot per placement instance and part, in the batches of the record's cell. */
  #addSlots(record: OwnerRecord): void {
    const { owner, species, placements, cellX, cellZ } = record;
    const instance = this.#instance;
    for (let p = 0; p < placements.length; p++) {
      const { placement, entry } = placements[p];
      const count = placement.transforms.length / TRANSFORM_FLOATS;
      for (let part = 0; part < entry.parts.length; part++) {
        const batch = this.#batchFor(species, entry, part, cellX, cellZ, !placement.thins);
        for (let i = 0; i < count; i++) {
          this.#writeMatrix(record, p, i);
          instance.tintL = placement.tints?.[i * 2] ?? 0;
          instance.tintHue = placement.tints?.[i * 2 + 1] ?? 0;
          instance.phase = placement.fades ? placement.ranks[i] ?? 0 : NO_FADE_PHASE;
          const index = addInstance(this.#batchContext, batch, owner.id, instance);
          this.#index.add(owner.id, batch, index);
          record.sources.push(p, i);
        }
        this.#queue(batch);
      }
    }
    this.#writeState(record);
  }

  /** Writes the batch-space matrix of instance `i` of placement `p` into `#matrix`. */
  #writeMatrix(record: OwnerRecord, p: number, i: number): void {
    const placement = record.placements[p].placement;
    const t = placement.transforms;
    const at = i * TRANSFORM_FLOATS;
    const { position, rotation, scale } = record.owner.transform;
    composeMatrix(position, rotation, scale, this.#owner);
    this.#owner[12] -= record.cellX * IMPOSTOR_BATCH_CELL_M;
    this.#owner[14] -= record.cellZ * IMPOSTOR_BATCH_CELL_M;
    writeYawScaleMatrix(
      t[at],
      t[at + 1],
      t[at + 2],
      t[at + 3],
      t[at + 4],
      this.#local,
      0,
      placement.footprintScale ?? 1,
    );
    multiplyMatrices(this.#owner, 0, this.#local, 0, this.#matrix, 0);
  }

  /** An owner's transform changed: rewrite its matrices, or move it to its new cell's batches. */
  #moved(record: OwnerRecord): void {
    writeBaked(record.owner.transform, record.baked);
    const position = record.owner.transform.position;
    const cellX = cellOf(position.x), cellZ = cellOf(position.z);
    if (cellX !== record.cellX || cellZ !== record.cellZ) {
      this.#removeSlots(record);
      record.cellX = cellX;
      record.cellZ = cellZ;
      record.sources.length = 0;
      this.#addSlots(record);
      return;
    }
    const slots = this.#index.slotsOf(record.owner.id);
    for (let s = 0; s < slots.length; s++) {
      this.#writeMatrix(record, record.sources[s * 2], record.sources[s * 2 + 1]);
      writeInstanceMatrix(slots[s].batch, slots[s].index, this.#matrix);
    }
  }

  /** The batch of a species mesh part in a cell (created when new). */
  #batchFor(
    species: string,
    entry: MeshEntry,
    part: number,
    cellX: number,
    cellZ: number,
    castShadow: boolean,
  ): OwnerBatch {
    const key = `${entry.key}|${part}|${cellX},${cellZ}`;
    let batch = this.#batches.get(key);
    if (batch === undefined) {
      batch = createOwnerBatch(this.#batchContext, {
        key,
        species,
        cellX,
        cellZ,
        entry: this.#retain(entry),
        part,
        castShadow,
      });
      this.#batches.set(key, batch);
      this.#list.push(batch);
    }
    return batch;
  }

  /** Removes the record's instances (highest index first, so no swap moves one of its own). */
  #removeSlots(record: OwnerRecord): void {
    const slots = [...this.#index.remove(record.owner.id)].sort((a, b) => b.index - a.index);
    for (const slot of slots) {
      const moved = removeInstance(slot.batch, slot.index);
      if (moved !== null) this.#index.moved(moved, slot.batch, slot.batch.count, slot.index);
      this.#queue(slot.batch);
    }
  }

  /** Forgets the record: its instances, its mesh entries and its species' bake meshes. */
  #drop(record: OwnerRecord): void {
    this.#removeSlots(record);
    this.#records.delete(record.owner.id);
    const list = this.#recordList;
    const at = list.indexOf(record);
    if (at >= 0) {
      list[at] = list[list.length - 1];
      list.length--;
    }
    for (const { entry } of record.placements) this.releaseMesh(entry);
    this.#species.invalidate(record.species);
  }

  #disposeBatch(batch: OwnerBatch, at: number): void {
    disposeOwnerBatch(this.#batchContext, batch);
    this.releaseMesh(batch.entry);
    this.#batches.delete(batch.key);
    this.#list[at] = this.#list[this.#list.length - 1];
    this.#list.length--;
    if (batch.queued) {
      const dirty = this.#dirty;
      const index = dirty.indexOf(batch);
      if (index >= 0 && index < this.#dirtyCount) {
        dirty[index] = dirty[--this.#dirtyCount];
        dirty[this.#dirtyCount] = null;
      }
      batch.queued = false;
    }
  }
}
