/**
 * The drawn Static Batch of each Chunk (M11 contract §11.5, PERF-06), kept apart from the owner
 * bookkeeping in `static_batches.ts`: a rebuild submits one `{ kind: "merge" }` job for the Chunk's
 * items (one part per Material Family), colors the parts in apply slices and replaces the Chunk's
 * meshes (one draw per Chunk and family, `generated` material, normal culling). Older results are
 * dropped. Merged vertices are relative to the Chunk's corner; each draw sits at corner − origin.
 *
 * Landing: {@link StaticChunks.whenLanded} runs a callback in the apply step in which every given
 * Chunk has drawn a rebuild requested after the call, so a change of several draws can be shown
 * in one step.
 *
 * @module
 */

import { getLogger, isToyArtError, type Vec3 } from "@toyart/core";
import type { GeneratedMesh, GenerationPool, MeshData } from "@toyart/procgen";
import type { GeneratedMaterialSource } from "../materials/toy_materials.ts";
import { withExtras } from "../particles/three_extras.ts";
import type { Material, Mesh, Scene, ThreeModule } from "../three_types.ts";
import { type ApplyQueue, GENERATION_APPLY_VERTICES } from "./apply_queue.ts";
import { disposeDrawGeometry, drawGeometry } from "./generated_geometry.ts";
import type { GeneratedMeshCache, MeshEntry } from "./generated_mesh_cache.ts";
import { staticChunkCorner, type StaticItem } from "./static_batch_plan.ts";
import { swapRemove } from "./swap_remove.ts";

interface ChunkDraws {
  readonly entry: MeshEntry;
  readonly meshes: { readonly mesh: Mesh; readonly material: Material }[];
  /** The Chunk's World corner (its merged vertices are relative to it), m. */
  readonly cornerX: number;
  readonly cornerZ: number;
}

/** Called once every Chunk in `chunks` has landed a rebuild requested after `after`. */
interface LandingWaiter {
  readonly chunks: Set<string>;
  readonly after: number;
  readonly done: () => void;
}

/** What {@link StaticChunks} needs from the backend. */
export interface StaticChunksContext {
  readonly three: ThreeModule;
  readonly scene: Scene;
  readonly materials: GeneratedMaterialSource;
  readonly cache: GeneratedMeshCache;
  readonly queue: ApplyQueue;
  readonly pool: () => GenerationPool;
}

/** The Chunk draws of one backend's Static Batches (see the module doc). */
export class StaticChunks {
  readonly #context: StaticChunksContext;
  readonly #chunks = new Map<string, ChunkDraws>();
  /** The values of `#chunks`, walked every Frame. */
  readonly #chunkList: ChunkDraws[] = [];
  /** Latest merge request per Chunk (older results are dropped). */
  readonly #requests = new Map<string, number>();
  readonly #waiters = new Set<LandingWaiter>();
  readonly #origin = { x: 0, y: 0, z: 0 };
  #nextRequest = 0;
  #inFlight = 0;

  constructor(context: StaticChunksContext) {
    this.#context = context;
  }

  /** Merge jobs in flight. */
  get pending(): number {
    return this.#inFlight;
  }

  /** True while a {@link StaticChunks.whenLanded} callback waits. */
  get waiting(): boolean {
    return this.#waiters.size > 0;
  }

  /** Static draws (one per Chunk and Material Family). */
  get draws(): number {
    let draws = 0;
    for (const chunk of this.#chunkList) draws += chunk.meshes.length;
    return draws;
  }

  /**
   * Runs `done` once every Chunk in `chunks` has drawn a rebuild requested from now on (at once
   * when `chunks` is empty). Returns a function that cancels it.
   */
  whenLanded(chunks: Set<string>, done: () => void): () => void {
    if (chunks.size === 0) {
      done();
      return () => {};
    }
    const waiter: LandingWaiter = { chunks, after: this.#nextRequest, done };
    this.#waiters.add(waiter);
    return () => this.#waiters.delete(waiter);
  }

  /** Rebuilds a Chunk from its items (none: its draws go). */
  rebuild(chunk: string, items: StaticItem<GeneratedMesh>[]): void {
    const request = ++this.#nextRequest;
    this.#requests.set(chunk, request);
    if (items.length === 0) {
      this.#replace(chunk, null);
      this.#land(chunk, request);
      return;
    }
    const pool = this.#context.pool();
    const group = `static:${chunk}`;
    pool.cancelGroup(group);
    this.#inFlight++;
    pool.run({ kind: "merge", items }, { group, cache: true }).then(
      (result) => {
        this.#inFlight--;
        if (result.kind !== "merge" || this.#requests.get(chunk) !== request) return;
        this.#apply(chunk, request, result.parts);
      },
      (error: unknown) => {
        this.#inFlight--;
        if (error instanceof DOMException && error.name === "AbortError") return;
        getLogger("render").warn(isToyArtError(error) ? error : String(error));
        // Nothing better will come for this request: release whatever waits on it.
        if (this.#requests.get(chunk) === request) this.#land(chunk, request);
      },
    );
  }

  /**
   * Each Frame: places every Chunk draw at its corner − the Floating Origin (float64, so the
   * render-space offset is exact before the GPU sees it). Allocation-free.
   */
  place(origin: Readonly<Vec3>): void {
    this.#origin.x = origin.x;
    this.#origin.y = origin.y;
    this.#origin.z = origin.z;
    const chunks = this.#chunkList;
    for (let chunk = 0; chunk < chunks.length; chunk++) placeDraws(chunks[chunk], origin);
  }

  /** Removes every draw and forgets the waiters. */
  dispose(): void {
    this.#waiters.clear();
    for (const key of [...this.#chunks.keys()]) this.#replace(key, null);
    this.#requests.clear();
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
        // One slice per step: colors (with the bounding spheres), then the swap.
        if (!cache.isColored(entry)) {
          cache.advanceColors(entry, GENERATION_APPLY_VERTICES);
          return false;
        }
        this.#replace(chunk, entry);
        this.#land(chunk, request);
        return true;
      },
      cancel: () => cache.release(entry),
    });
  }

  /** A Chunk drew the rebuild of `request`: runs the waiters it completes. */
  #land(chunk: string, request: number): void {
    for (const waiter of [...this.#waiters]) {
      if (request <= waiter.after || !waiter.chunks.delete(chunk)) continue;
      if (waiter.chunks.size > 0) continue;
      this.#waiters.delete(waiter);
      waiter.done();
    }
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
      swapRemove(this.#chunkList, old);
    }
    if (entry === null) return;
    const meshes = entry.parts.map((part) => {
      const material = materials.acquire(part.family, false, part.part.bake);
      const mesh = new (withExtras(three).Mesh)(drawGeometry(three, part), material);
      mesh.name = `generated:static:${chunk}:${part.family}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh as never);
      return { mesh, material };
    });
    const corner = { x: 0, z: 0 };
    staticChunkCorner(chunk, corner);
    const draws: ChunkDraws = { entry, meshes, cornerX: corner.x, cornerZ: corner.z };
    placeDraws(draws, this.#origin);
    this.#chunks.set(chunk, draws);
    this.#chunkList.push(draws);
  }
}

/** Places one Chunk's meshes at corner − origin. */
function placeDraws(draws: ChunkDraws, origin: Readonly<Vec3>): void {
  // `0 - y`, not `-y`: an origin y of 0 would give -0, a heap number on every write.
  const x = draws.cornerX - origin.x, y = 0 - origin.y, z = draws.cornerZ - origin.z;
  const meshes = draws.meshes;
  for (let index = 0; index < meshes.length; index++) meshes[index].mesh.position.set(x, y, z);
}
