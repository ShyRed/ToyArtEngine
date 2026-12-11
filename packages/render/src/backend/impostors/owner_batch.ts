/**
 * One Owner Batch (PERF-15; M23 contract §4.1, ADR 0142): the `InstancedMesh` that draws every
 * near Impostor owner of one species, one part and one 64 m cell with the `generatedInstanced`
 * material, and its instance buffers. `owner_batches.ts` decides which instances go where; this
 * file builds, grows, writes and frees one batch.
 *
 * - Instance attributes: the matrix (relative to the cell's corner, so the floats stay precise far
 *   from the World origin; the mesh sits at the corner minus the Floating Origin), the M11
 *   `instanceTint` and `instanceOrigin`, and `ownerState` (fade, hidden, sway phase; §4.4).
 * - Capacity grows by doubling: a new geometry and mesh over the same material (no new pipeline),
 *   never per Frame. Removal moves the last instance into the gap (`removeInstance`).
 * - `userData.toyartMaxInstanceScale` holds the largest instance scale (§5.2, the far cascade's
 *   caster radius); `userData[OWNER_BATCH_USER_DATA]` the batch, for picking (`ownerAt`).
 * - A batch whose instances are all hidden (every owner behind its card, or hidden) is not drawn
 *   (`mesh.visible = false` from its next upload): its instances would collapse to no fragments
 *   anyway, so the picture is the same with one draw less per pass (scene and each shadow map).
 *
 * @module
 */

import type { EntityId } from "@toyart/core";
import { disposeDrawGeometry, drawGeometry } from "../generated/generated_geometry.ts";
import { MAX_INSTANCE_SCALE_KEY } from "../generated/instance_data.ts";
import type { MeshEntry } from "../generated/generated_mesh_cache.ts";
import {
  INSTANCE_ORIGIN_ATTRIBUTE,
  INSTANCE_TINT_ATTRIBUTE,
  OWNER_STATE_ATTRIBUTE,
  OWNER_STATE_FLOATS,
  OWNER_STATE_PHASE,
} from "../generated/generated_attributes.ts";
import type { Any } from "../grass/grass_material.ts";
import type { GeneratedMaterialSource } from "../materials/toy_materials.ts";
import type { Material } from "../three_types.ts";

/** The `userData` key of the batch an Owner Batch mesh draws (picking). */
export const OWNER_BATCH_USER_DATA = "toyartOwnerBatch";

/** Instances a new batch has room for. */
export const OWNER_BATCH_INITIAL_CAPACITY = 8;

/** What a batch needs from the backend. */
export interface OwnerBatchContext {
  readonly three: Any;
  readonly scene: Any;
  readonly materials: GeneratedMaterialSource;
}

/** Where a batch draws: species, mesh, part and cell. */
export interface OwnerBatchSource {
  readonly key: string;
  readonly species: string;
  readonly cellX: number;
  readonly cellZ: number;
  /** The species mesh (acquired by the batch's creator for the batch's lifetime). */
  readonly entry: MeshEntry;
  readonly part: number;
  readonly castShadow: boolean;
}

/** One Owner Batch (see the module doc). */
export interface OwnerBatch extends OwnerBatchSource {
  readonly material: Material;
  mesh: Any;
  tints: Any;
  origins: Any;
  state: Any;
  capacity: number;
  count: number;
  /** The owner of each instance. */
  readonly owners: EntityId[];
  maxInstanceScale: number;
  /** The bounding sphere needs recomputing (an instance was added, removed or moved). */
  boundsDirty: boolean;
  /** Every buffer uploads whole at the next flush (instances were added, removed or moved). */
  fullUpload: boolean;
  /** The `ownerState` range written since the last flush: [stateFrom, stateTo), empty when equal. */
  stateFrom: number;
  stateTo: number;
  /** True while the batch waits in the flush list. */
  queued: boolean;
  /** The reused update range of `ownerState` (no object per flush). */
  readonly range: { start: number; count: number };
  /** Consecutive syncs the batch held no instance. */
  idleFrames: number;
}

/** Creates an empty batch in the scene. */
export function createOwnerBatch(context: OwnerBatchContext, source: OwnerBatchSource): OwnerBatch {
  const part = source.entry.parts[source.part];
  const batch: OwnerBatch = {
    ...source,
    material: context.materials.acquire(part.family, true, part.part.bake),
    mesh: null,
    tints: null,
    origins: null,
    state: null,
    capacity: 0,
    count: 0,
    owners: [],
    maxInstanceScale: 1,
    boundsDirty: true,
    fullUpload: true,
    stateFrom: 0,
    stateTo: 0,
    queued: false,
    range: { start: 0, count: 0 },
    idleFrames: 0,
  };
  growOwnerBatch(context, batch, OWNER_BATCH_INITIAL_CAPACITY);
  return batch;
}

/**
 * Gives the batch room for `capacity` instances: a new geometry and mesh with the instances
 * copied, over the same material (the pipeline is reused).
 */
export function growOwnerBatch(
  context: OwnerBatchContext,
  batch: OwnerBatch,
  capacity: number,
): void {
  const three = context.three;
  const part = batch.entry.parts[batch.part];
  const geometry = drawGeometry(three, part, true);
  const attribute = (floats: number) =>
    new three.InstancedBufferAttribute(new Float32Array(capacity * floats), floats);
  const tints = attribute(2), origins = attribute(3);
  const state = attribute(OWNER_STATE_FLOATS);
  geometry.setAttribute(INSTANCE_TINT_ATTRIBUTE, tints);
  geometry.setAttribute(INSTANCE_ORIGIN_ATTRIBUTE, origins);
  geometry.setAttribute(OWNER_STATE_ATTRIBUTE, state);
  const mesh = new three.InstancedMesh(geometry, batch.material, capacity);
  const old = batch.mesh;
  if (old !== null) {
    mesh.instanceMatrix.array.set(old.instanceMatrix.array);
    tints.array.set(batch.tints.array);
    origins.array.set(batch.origins.array);
    state.array.set(batch.state.array);
    mesh.position.copy(old.position);
    old.removeFromParent();
    // The shared part attributes stay: they belong to the species mesh entry.
    disposeDrawGeometry(old.geometry, false);
  }
  mesh.count = batch.count;
  mesh.name = `generated:owners:${batch.key}`;
  mesh.castShadow = batch.castShadow;
  mesh.receiveShadow = true;
  mesh.visible = batch.count > 0;
  mesh.userData[OWNER_BATCH_USER_DATA] = batch;
  mesh.userData[MAX_INSTANCE_SCALE_KEY] = batch.maxInstanceScale;
  batch.mesh = mesh;
  batch.tints = tints;
  batch.origins = origins;
  batch.state = state;
  batch.capacity = capacity;
  batch.boundsDirty = true;
  batch.fullUpload = true;
  context.scene.add(mesh);
}

/** One instance to write: its batch-space matrix (16 floats at `offset`) and attributes. */
export interface OwnerInstance {
  readonly matrix: Float64Array;
  readonly tintL: number;
  readonly tintHue: number;
  readonly phase: number;
}

/**
 * Appends an instance of `owner` (growing the batch when full) and returns its index. Not per
 * Frame: an owner's instances are added when its content lands or it changes cell.
 */
export function addInstance(
  context: OwnerBatchContext,
  batch: OwnerBatch,
  owner: EntityId,
  instance: OwnerInstance,
): number {
  if (batch.count >= batch.capacity) growOwnerBatch(context, batch, batch.capacity * 2);
  const index = batch.count++;
  batch.owners[index] = owner;
  writeInstanceMatrix(batch, index, instance.matrix);
  batch.tints.array[index * 2] = instance.tintL;
  batch.tints.array[index * 2 + 1] = instance.tintHue;
  batch.state.array[index * OWNER_STATE_FLOATS + OWNER_STATE_PHASE] = instance.phase;
  batch.mesh.count = batch.count;
  batch.mesh.visible = true;
  batch.idleFrames = 0;
  batch.fullUpload = true;
  return index;
}

/** Writes instance `index`'s matrix (batch space) and origin; tracks the largest scale. */
export function writeInstanceMatrix(batch: OwnerBatch, index: number, m: Float64Array): void {
  const matrices = batch.mesh.instanceMatrix.array as Float32Array;
  for (let i = 0; i < 16; i++) matrices[index * 16 + i] = m[i];
  const origins = batch.origins.array as Float32Array;
  origins[index * 3] = m[12];
  origins[index * 3 + 1] = m[13];
  origins[index * 3 + 2] = m[14];
  const scale = Math.sqrt(
    Math.max(
      m[0] * m[0] + m[1] * m[1] + m[2] * m[2],
      m[4] * m[4] + m[5] * m[5] + m[6] * m[6],
      m[8] * m[8] + m[9] * m[9] + m[10] * m[10],
    ),
  );
  if (scale > batch.maxInstanceScale) {
    batch.maxInstanceScale = scale;
    batch.mesh.userData[MAX_INSTANCE_SCALE_KEY] = scale;
  }
  batch.boundsDirty = true;
  batch.fullUpload = true;
}

/**
 * Removes instance `index` by moving the last instance into its place; returns the owner of the
 * moved instance (whose slot moved from the last index to `index`), or null when none moved.
 */
export function removeInstance(batch: OwnerBatch, index: number): EntityId | null {
  const last = batch.count - 1;
  let moved: EntityId | null = null;
  if (index < last) {
    copyFloats(batch.mesh.instanceMatrix.array, 16, last, index);
    copyFloats(batch.tints.array, 2, last, index);
    copyFloats(batch.origins.array, 3, last, index);
    copyFloats(batch.state.array, OWNER_STATE_FLOATS, last, index);
    moved = batch.owners[last];
    batch.owners[index] = moved;
  }
  batch.owners.length = last;
  batch.count = last;
  batch.mesh.count = last;
  batch.mesh.visible = last > 0;
  batch.boundsDirty = true;
  batch.fullUpload = true;
  return moved;
}

function copyFloats(array: Float32Array, floats: number, from: number, to: number): void {
  for (let i = 0; i < floats; i++) array[to * floats + i] = array[from * floats + i];
}

/**
 * Writes instance `index`'s `ownerState` (fade, hidden 0/1) and widens the dirty range; true when
 * a value changed. The fade is compared as the float32 the buffer holds, so an unchanged fade
 * writes nothing. Allocation-free.
 */
export function writeOwnerState(
  batch: OwnerBatch,
  index: number,
  fade: number,
  hidden: number,
): boolean {
  const state = batch.state.array as Float32Array;
  const at = index * OWNER_STATE_FLOATS;
  if (state[at] === Math.fround(fade) && state[at + 1] === hidden) return false;
  state[at] = fade;
  state[at + 1] = hidden;
  if (batch.stateFrom === batch.stateTo) {
    batch.stateFrom = index;
    batch.stateTo = index + 1;
  } else {
    if (index < batch.stateFrom) batch.stateFrom = index;
    if (index + 1 > batch.stateTo) batch.stateTo = index + 1;
  }
  return true;
}

/**
 * Marks the batch's changed buffers for upload: every buffer after a structural change, else only
 * the written `ownerState` range (`updateRanges` with one reused range object). Allocation-free
 * while the backend has not cleared the ranges.
 *
 * The backend uploads an attribute's ranges, and clears them, only when it draws the attribute.
 * A batch that is not drawn (culled in every pass, or `visible = false`) keeps its pending range,
 * so a later write widens it instead of replacing it; a whole-buffer upload is pending as one
 * range over the whole buffer, so a later partial write cannot shrink it.
 */
export function uploadOwnerBatch(batch: OwnerBatch): void {
  const state = batch.state;
  if (batch.fullUpload) {
    batch.fullUpload = false;
    batch.mesh.instanceMatrix.needsUpdate = true;
    batch.tints.needsUpdate = true;
    batch.origins.needsUpdate = true;
    markStateRange(state, batch.range, 0, state.array.length);
  } else if (batch.stateTo > batch.stateFrom) {
    markStateRange(
      state,
      batch.range,
      batch.stateFrom * OWNER_STATE_FLOATS,
      batch.stateTo * OWNER_STATE_FLOATS,
    );
  }
  batch.stateFrom = 0;
  batch.stateTo = 0;
  batch.mesh.visible = hasShownInstance(batch);
}

/**
 * Queues the `ownerState` floats [from, to) for upload through the reused `range`: widened while
 * the range is still pending (the backend has not uploaded it), else set anew. Ranges another
 * writer left make it the whole buffer.
 */
function markStateRange(
  state: Any,
  range: { start: number; count: number },
  from: number,
  to: number,
): void {
  const ranges = state.updateRanges;
  if (ranges.length === 1 && ranges[0] === range) {
    const end = Math.max(range.start + range.count, to);
    range.start = Math.min(range.start, from);
    range.count = end - range.start;
  } else {
    if (ranges.length > 0) {
      from = 0;
      to = state.array.length;
      ranges.length = 0;
    }
    range.start = from;
    range.count = to - from;
    ranges.push(range);
  }
  state.needsUpdate = true;
}

/**
 * True when some instance of the batch is not hidden (`ownerState.y < 0.5`). Read at an upload
 * only, so a batch whose owners are all behind their cards issues no draw. Allocation-free.
 */
export function hasShownInstance(batch: OwnerBatch): boolean {
  const state = batch.state.array as Float32Array;
  for (let i = 0; i < batch.count; i++) {
    if (state[i * OWNER_STATE_FLOATS + 1] < 0.5) return true;
  }
  return false;
}

/** Removes the batch's mesh and frees its geometry and material (not the mesh entry). */
export function disposeOwnerBatch(context: OwnerBatchContext, batch: OwnerBatch): void {
  batch.mesh.removeFromParent();
  disposeDrawGeometry(batch.mesh.geometry, batch.entry.users <= 1);
  context.materials.release(batch.material);
}
