/**
 * The per-owner draws around the Static Batches (M11 contract §11.5, §11.8), kept apart from
 * `static_batches.ts`:
 *
 * - {@link LooseDraws}: an owner's single meshes drawn on their own (one mesh per placement and
 *   part, `generated` material) under a root placed at the owner every Frame, while the owner moves
 *   or until the Chunk rebuild that contains it lands. Their cache entries are colored at once.
 * - {@link PickProxies}: a box per owner over its single placements, never drawn, for picking.
 * - The matrix and bounds helpers of single placements.
 *
 * @module
 */

import type { EntityId, Quat, Vec3 } from "@toyart/core";
import type { GeneratedMaterialSource } from "../materials/toy_materials.ts";
import { withExtras } from "../particles/three_extras.ts";
import type {
  BufferGeometry,
  Material,
  Mesh,
  Object3D,
  Scene,
  ThreeModule,
} from "../three_types.ts";
import { disposeDrawGeometry, drawGeometry } from "./generated_geometry.ts";
import type { GeneratedMeshCache, MeshEntry } from "./generated_mesh_cache.ts";
import type { GeneratedPlacement } from "./generated_types.ts";
import { composeMatrix, multiplyMatrices, writeYawScaleMatrix } from "./instance_data.ts";

/** A transform as the owner's Component holds it. */
export interface OwnerTransform {
  readonly position: Readonly<Vec3>;
  readonly rotation: Readonly<Quat>;
  readonly scale: Readonly<Vec3>;
}

/** What loose draws need from the backend. */
export interface LooseDrawsContext {
  readonly three: ThreeModule;
  readonly scene: Scene;
  readonly materials: GeneratedMaterialSource;
  readonly cache: GeneratedMeshCache;
}

/** An owner's single meshes drawn outside the Chunk batches (see the module doc). */
export class LooseDraws {
  readonly #context: LooseDrawsContext;
  readonly #root: Object3D;
  readonly #draws: {
    readonly entry: MeshEntry;
    readonly mesh: Mesh;
    readonly material: Material;
  }[] = [];

  /** Creates and adds the meshes; `keyOf()` gives each placement a fresh cache key. */
  constructor(
    context: LooseDrawsContext,
    owner: EntityId,
    placements: readonly GeneratedPlacement[],
    keyOf: () => string,
  ) {
    this.#context = context;
    const { three, scene, materials, cache } = context;
    this.#root = new three.Group();
    this.#root.name = `generated:loose:${owner}`;
    for (const placement of placements) {
      const entry = cache.acquire(keyOf(), placement.mesh);
      cache.advanceColors(entry, Number.MAX_SAFE_INTEGER);
      const t = placement.transforms;
      const footprint = placement.footprintScale ?? 1;
      for (const part of entry.parts) {
        const material = materials.acquire(part.family, false, part.part.bake);
        const mesh = new (withExtras(three).Mesh)(drawGeometry(three, part), material);
        mesh.name = `generated:loose:${owner}:${part.family}`;
        mesh.userData.entityId = owner;
        mesh.position.set(t[0], t[1], t[2]);
        mesh.quaternion.set(0, Math.sin(t[3] / 2), 0, Math.cos(t[3] / 2));
        mesh.scale.set(t[4] * footprint, t[4], t[4] * footprint);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.#root.add(mesh as never);
        this.#draws.push({ entry, mesh, material });
      }
    }
    scene.add(this.#root as never);
  }

  /** Meshes drawn. */
  get size(): number {
    return this.#draws.length;
  }

  /** Places the root at the owner's transform minus the Floating Origin. Allocation-free. */
  place(transform: OwnerTransform, origin: Readonly<Vec3>, hidden: boolean): void {
    const { position, rotation, scale } = transform;
    const root = this.#root;
    root.position.set(position.x - origin.x, position.y - origin.y, position.z - origin.z);
    root.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
    root.scale.set(scale.x, scale.y, scale.z);
    root.visible = !hidden;
  }

  /** Removes the meshes and gives their materials and cache entries back. */
  dispose(): void {
    this.#root.removeFromParent();
    const { materials, cache } = this.#context;
    const released = new Set<MeshEntry>();
    for (const draw of this.#draws) {
      disposeDrawGeometry(draw.mesh.geometry as never, true);
      materials.release(draw.material);
      if (!released.has(draw.entry)) {
        released.add(draw.entry);
        cache.release(draw.entry);
      }
    }
    this.#draws.length = 0;
  }
}

/** Raycasting needs a material; the pick proxies are never drawn (both sides hit). */
const PROXY_MATERIAL = { side: 2 } as unknown as Material;

/** Box proxies for picking Static Batch owners (see the module doc). */
export class PickProxies {
  readonly #three: ThreeModule;
  #geometry: BufferGeometry | null = null;
  readonly #owner = new Float64Array(16);
  readonly #box = new Float64Array(16);
  readonly #world = new Float64Array(16);

  constructor(three: ThreeModule) {
    this.#three = three;
  }

  /** A new proxy (a unit box, placed by {@link PickProxies.place}). */
  create(): Mesh {
    const geometry = this.#geometry ??= new this.#three.BoxGeometry(1, 1, 1);
    const proxy = new this.#three.Mesh(geometry, PROXY_MATERIAL);
    proxy.matrixAutoUpdate = false;
    return proxy;
  }

  /** Sets the proxy's world matrix: `bounds` (owner space) at the owner, minus the origin. */
  place(
    proxy: Mesh,
    transform: OwnerTransform,
    bounds: Readonly<Float64Array>,
    origin: Readonly<Vec3>,
  ): void {
    const owner = this.#owner;
    composeMatrix(transform.position, transform.rotation, transform.scale, owner);
    owner[12] -= origin.x;
    owner[13] -= origin.y;
    owner[14] -= origin.z;
    const box = this.#box;
    box.fill(0);
    box[0] = Math.max(bounds[3] - bounds[0], 1e-3);
    box[5] = Math.max(bounds[4] - bounds[1], 1e-3);
    box[10] = Math.max(bounds[5] - bounds[2], 1e-3);
    box[12] = (bounds[0] + bounds[3]) / 2;
    box[13] = (bounds[1] + bounds[4]) / 2;
    box[14] = (bounds[2] + bounds[5]) / 2;
    box[15] = 1;
    multiplyMatrices(owner, 0, box, 0, this.#world, 0);
    const elements = proxy.matrixWorld.elements as number[];
    for (let i = 0; i < 16; i++) elements[i] = this.#world[i];
  }

  /** Frees the shared box geometry. */
  dispose(): void {
    this.#geometry?.dispose();
    this.#geometry = null;
  }
}

/** The instance matrix of a single placement in its owner's space. */
export function writeLocalMatrix(placement: GeneratedPlacement, out: Float64Array): void {
  const t = placement.transforms;
  writeYawScaleMatrix(t[0], t[1], t[2], t[3], t[4], out, 0, placement.footprintScale ?? 1);
}

/** Owner-space bounds (min xyz, max xyz) of every placement's mesh under its instance matrix. */
export function writeOwnerBounds(
  placements: readonly GeneratedPlacement[],
  out: Float64Array,
): void {
  out.set([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
  const local = new Float64Array(16);
  for (const placement of placements) {
    writeLocalMatrix(placement, local);
    const { min, max } = placement.mesh.bounds;
    for (let corner = 0; corner < 8; corner++) {
      const x = corner & 1 ? max.x : min.x;
      const y = corner & 2 ? max.y : min.y;
      const z = corner & 4 ? max.z : min.z;
      const wx = local[0] * x + local[4] * y + local[8] * z + local[12];
      const wy = local[1] * x + local[5] * y + local[9] * z + local[13];
      const wz = local[2] * x + local[6] * y + local[10] * z + local[14];
      out[0] = Math.min(out[0], wx);
      out[1] = Math.min(out[1], wy);
      out[2] = Math.min(out[2], wz);
      out[3] = Math.max(out[3], wx);
      out[4] = Math.max(out[4], wy);
      out[5] = Math.max(out[5], wz);
    }
  }
  if (placements.length === 0) out.fill(0);
}

/** Copies a transform into `baked` (10 numbers), field by field (no allocation). */
export function writeBaked(transform: OwnerTransform, baked: Float64Array): void {
  const { position, rotation, scale } = transform;
  baked[0] = position.x;
  baked[1] = position.y;
  baked[2] = position.z;
  baked[3] = rotation.x;
  baked[4] = rotation.y;
  baked[5] = rotation.z;
  baked[6] = rotation.w;
  baked[7] = scale.x;
  baked[8] = scale.y;
  baked[9] = scale.z;
}

/** True when a transform differs from the one written into `baked`. */
export function differsFromBaked(
  transform: OwnerTransform,
  baked: Readonly<Float64Array>,
): boolean {
  const { position, rotation, scale } = transform;
  const b = baked;
  return b[0] !== position.x || b[1] !== position.y || b[2] !== position.z ||
    b[3] !== rotation.x || b[4] !== rotation.y || b[5] !== rotation.z || b[6] !== rotation.w ||
    b[7] !== scale.x || b[8] !== scale.y || b[9] !== scale.z;
}
