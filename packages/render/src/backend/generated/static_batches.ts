/**
 * Static Batches (M11 contract §11.5, PERF-06): a mesh an owner draws exactly once is merged with
 * the other single meshes of its Chunk. `static_batch_plan.ts` files the items by Chunk and
 * debounces; when a Chunk is due, one `{ kind: "merge" }` job merges its items in the Generation
 * Pool (one part per Material Family), the parts are colored in apply slices, and the Chunk's new
 * meshes (one draw per Chunk and family, `generated` material, normal culling) replace the old.
 *
 * Items are baked in world space (owner transform × instance), so an owner that moves re-files its
 * items (a rebuild of its Chunks, never a regeneration).
 *
 * @module
 */

import { type EntityId, getLogger, isToyArtError, type Vec3 } from "@toyart/core";
import type { GeneratedMesh, GenerationPool, MeshData } from "@toyart/procgen";
import type { Material, Mesh, Scene, ThreeModule } from "../three_types.ts";
import type { GeneratedMaterialSource } from "../materials/toy_materials.ts";
import { withExtras } from "../particles/three_extras.ts";
import { type ApplyQueue, GENERATION_APPLY_VERTICES } from "./apply_queue.ts";
import { disposeDrawGeometry, drawGeometry } from "./generated_geometry.ts";
import type { GeneratedMeshCache, MeshEntry } from "./generated_mesh_cache.ts";
import type { GeneratedOwner, GeneratedPlacement } from "./generated_types.ts";
import { composeMatrix, multiplyMatrices, writeYawScaleMatrix } from "./instance_data.ts";
import { StaticBatchPlan, type StaticItem } from "./static_batch_plan.ts";

interface ChunkDraws {
  readonly entry: MeshEntry;
  readonly meshes: { readonly mesh: Mesh; readonly material: Material }[];
}

interface StaticOwner {
  readonly owner: GeneratedOwner;
  readonly placements: readonly GeneratedPlacement[];
  /** The transform the items were baked with (position, rotation, scale: 10 numbers). */
  readonly baked: Float64Array;
}

/** What {@link StaticBatches} needs from the backend. */
export interface StaticBatchesContext {
  readonly three: ThreeModule;
  readonly scene: Scene;
  readonly materials: GeneratedMaterialSource;
  readonly cache: GeneratedMeshCache;
  readonly queue: ApplyQueue;
  readonly pool: () => GenerationPool;
  readonly now: () => number;
}

/** The Static Batches of one backend (see the module doc). */
export class StaticBatches {
  readonly #context: StaticBatchesContext;
  readonly #plan = new StaticBatchPlan<GeneratedMesh>();
  readonly #owners = new Map<EntityId, StaticOwner>();
  readonly #chunks = new Map<string, ChunkDraws>();
  /** Latest merge request per Chunk (older results are dropped). */
  readonly #requests = new Map<string, number>();
  #nextRequest = 0;
  #inFlight = 0;
  readonly #ownerMatrix = new Float64Array(16);
  readonly #localMatrix = new Float64Array(16);

  constructor(context: StaticBatchesContext) {
    this.#context = context;
  }

  /** Merge jobs in flight. */
  get pending(): number {
    return this.#inFlight;
  }

  /** True while a Chunk waits for its debounced rebuild or a merge job runs. */
  get busy(): boolean {
    return this.#inFlight > 0 || this.#plan.dirty;
  }

  /** Static draws (one per Chunk and Material Family). */
  get draws(): number {
    let draws = 0;
    for (const chunk of this.#chunks.values()) draws += chunk.meshes.length;
    return draws;
  }

  /** Replaces an owner's single-instance placements (empty: removes them). */
  setOwner(owner: GeneratedOwner, placements: readonly GeneratedPlacement[]): void {
    if (placements.length === 0) {
      this.removeOwner(owner.id);
      return;
    }
    const baked = new Float64Array(10);
    this.#owners.set(owner.id, { owner, placements, baked });
    this.#file(this.#owners.get(owner.id)!);
  }

  /** Removes an owner's items (its Chunks rebuild). */
  removeOwner(owner: EntityId): void {
    if (!this.#owners.delete(owner)) return;
    this.#plan.removeOwner(owner, this.#context.now());
  }

  /** Each Frame: re-files moved owners, submits due merges, places draws at the Floating Origin. */
  sync(origin: Readonly<Vec3>): void {
    for (const owner of this.#owners.values()) {
      if (transformChanged(owner)) this.#file(owner);
    }
    for (const chunk of this.#plan.takeDue(this.#context.now())) this.#merge(chunk);
    for (const chunk of this.#chunks.values()) {
      for (const { mesh } of chunk.meshes) mesh.position.set(-origin.x, -origin.y, -origin.z);
    }
  }

  /** Removes every draw. */
  dispose(): void {
    for (const key of [...this.#chunks.keys()]) this.#replace(key, null);
    this.#requests.clear();
  }

  #file(state: StaticOwner): void {
    const { position, rotation, scale } = state.owner.transform;
    state.baked.set([
      position.x,
      position.y,
      position.z,
      rotation.x,
      rotation.y,
      rotation.z,
      rotation.w,
      scale.x,
      scale.y,
      scale.z,
    ]);
    composeMatrix(position, rotation, scale, this.#ownerMatrix);
    const items: StaticItem<GeneratedMesh>[] = [];
    for (const placement of state.placements) {
      const t = placement.transforms;
      writeYawScaleMatrix(t[0], t[1], t[2], t[3], t[4], this.#localMatrix, 0);
      const matrix = new Float32Array(16);
      multiplyMatrices(this.#ownerMatrix, 0, this.#localMatrix, 0, matrix, 0);
      items.push({ mesh: placement.mesh, matrix });
    }
    this.#plan.setOwnerItems(state.owner.id, items, this.#context.now());
  }

  #merge(chunk: string): void {
    const items = this.#plan.itemsOf(chunk);
    const request = ++this.#nextRequest;
    this.#requests.set(chunk, request);
    if (items.length === 0) {
      this.#replace(chunk, null);
      return;
    }
    const pool = this.#context.pool();
    const group = `static:${chunk}`;
    pool.cancelGroup(group);
    this.#inFlight++;
    pool.run({ kind: "merge", items }, { group }).then(
      (result) => {
        this.#inFlight--;
        if (result.kind !== "merge" || this.#requests.get(chunk) !== request) return;
        this.#apply(chunk, request, result.parts);
      },
      (error: unknown) => {
        this.#inFlight--;
        if (error instanceof DOMException && error.name === "AbortError") return;
        getLogger("render").warn(isToyArtError(error) ? error : String(error));
      },
    );
  }

  #apply(chunk: string, request: number, parts: readonly MeshData[]): void {
    const { cache, queue } = this.#context;
    const mesh: GeneratedMesh = {
      parts,
      sockets: [],
      bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } },
    };
    const entry = cache.acquire(`static:${chunk}#${request}`, mesh);
    queue.push({
      step: () => {
        if (this.#requests.get(chunk) !== request) {
          cache.release(entry);
          return true;
        }
        cache.advanceColors(entry, GENERATION_APPLY_VERTICES);
        if (!cache.isColored(entry)) return false;
        this.#replace(chunk, entry);
        return true;
      },
      cancel: () => cache.release(entry),
    });
  }

  #replace(chunk: string, entry: MeshEntry | null): void {
    const { three, scene, materials, cache } = this.#context;
    const old = this.#chunks.get(chunk);
    if (old !== undefined) {
      for (const { mesh, material } of old.meshes) {
        mesh.removeFromParent();
        disposeDrawGeometry(mesh.geometry as never, true);
        materials.release(material);
      }
      cache.release(old.entry);
      this.#chunks.delete(chunk);
    }
    if (entry === null) return;
    const meshes = entry.parts.map((part) => {
      const material = materials.acquire(part.family, false);
      const mesh = new (withExtras(three).Mesh)(drawGeometry(three, part), material);
      mesh.name = `generated:static:${chunk}:${part.family}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh as never);
      return { mesh, material };
    });
    this.#chunks.set(chunk, { entry, meshes });
  }
}

/** True when an owner's transform differs from the one its items were baked with. */
function transformChanged(state: StaticOwner): boolean {
  const { position, rotation, scale } = state.owner.transform;
  const b = state.baked;
  return b[0] !== position.x || b[1] !== position.y || b[2] !== position.z ||
    b[3] !== rotation.x || b[4] !== rotation.y || b[5] !== rotation.z || b[6] !== rotation.w ||
    b[7] !== scale.x || b[8] !== scale.y || b[9] !== scale.z;
}
