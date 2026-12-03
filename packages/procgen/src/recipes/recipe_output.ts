/**
 * Building a {@link RecipeOutput} (M11 contract §6.4): mesh keys, footprint radii, and the
 * per-mesh-key instance batches sorted by rank ascending.
 *
 * @module
 */

import type { Seed } from "@toyart/core";
import type { GeneratedMesh } from "../mesh/mesh_data.ts";
import type { InstanceTint } from "../variation/variation.ts";
import type { InstanceBatch, RecipeOutput } from "./recipe_document.ts";

/** Floats per instance in `InstanceBatch.transforms`: x, y, z, yaw, scale. */
export const INSTANCE_TRANSFORM_FLOATS = 5;
/** Floats per instance in `InstanceBatch.tints`: dL, dHue. */
export const INSTANCE_TINT_FLOATS = 2;

/**
 * The mesh key of a Recipe's variant: `<recipe>#<variant seed as 8 hex digits>`, plus `@lod<n>` for
 * a mesh level of detail above 0 (M13 §10.2).
 */
export function meshKeyOf(recipe: string, variantSeed: Seed, lod = 0): string {
  const key = `${recipe}#${(variantSeed >>> 0).toString(16).padStart(8, "0")}`;
  return lod === 0 ? key : `${key}@lod${lod}`;
}

/** The mesh's footprint radius in XZ: the farthest bounds corner from the pivot, meters. */
export function footprintRadius(mesh: GeneratedMesh): number {
  const { min, max } = mesh.bounds;
  const x = Math.max(Math.abs(min.x), Math.abs(max.x));
  const z = Math.max(Math.abs(min.z), Math.abs(max.z));
  return Math.hypot(x, z);
}

/** One placed instance before batching. */
export interface PlacedInstance {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  readonly tint: InstanceTint;
  readonly rank: number;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Collects meshes, instances and data outputs; `build()` sorts them into a RecipeOutput. */
export class RecipeOutputBuilder {
  readonly #meshes = new Map<string, GeneratedMesh>();
  readonly #instances = new Map<string, PlacedInstance[]>();
  readonly #data: Record<string, unknown> = {};

  /** True when the mesh key was added already (a variant is generated once). */
  hasMesh(key: string): boolean {
    return this.#meshes.has(key);
  }

  /** The mesh of a key added earlier. */
  mesh(key: string): GeneratedMesh {
    const mesh = this.#meshes.get(key);
    if (mesh === undefined) throw new Error(`No mesh "${key}" in this output.`);
    return mesh;
  }

  /** Adds a distinct mesh. */
  addMesh(key: string, mesh: GeneratedMesh): void {
    this.#meshes.set(key, mesh);
  }

  /** Adds one instance of a mesh key. */
  addInstance(key: string, instance: PlacedInstance): void {
    let list = this.#instances.get(key);
    if (list === undefined) this.#instances.set(key, list = []);
    list.push(instance);
  }

  /** Stores a data output by step id (or Recipe name). */
  addData(id: string, value: unknown): void {
    this.#data[id] = value;
  }

  /** Meshes and batches sorted by key; instances sorted by rank ascending (stable). */
  build(): RecipeOutput {
    const keys = [...this.#meshes.keys()].sort(compareText);
    const meshes = keys.map((key) => ({ key, mesh: this.#meshes.get(key)! }));
    const batches: InstanceBatch[] = [];
    for (const key of keys) {
      const instances = this.#instances.get(key);
      if (instances === undefined || instances.length === 0) continue;
      batches.push(batchOf(key, instances, footprintRadius(this.#meshes.get(key)!)));
    }
    return { meshes, batches, data: { ...this.#data } };
  }
}

/** Packs instances (sorted by rank, ties in insertion order) into typed arrays. */
function batchOf(meshKey: string, instances: readonly PlacedInstance[], radius: number) {
  const order = instances.map((_, index) => index).sort((a, b) =>
    instances[a].rank - instances[b].rank || a - b
  );
  const transforms = new Float32Array(order.length * INSTANCE_TRANSFORM_FLOATS);
  const tints = new Float32Array(order.length * INSTANCE_TINT_FLOATS);
  const ranks = new Float32Array(order.length);
  order.forEach((source, i) => {
    const instance = instances[source];
    transforms.set(
      [instance.x, instance.y, instance.z, instance.yaw, instance.scale],
      i * INSTANCE_TRANSFORM_FLOATS,
    );
    tints.set([instance.tint.dL, instance.tint.dHue], i * INSTANCE_TINT_FLOATS);
    ranks[i] = instance.rank;
  });
  return { meshKey, transforms, tints, ranks, radius };
}
