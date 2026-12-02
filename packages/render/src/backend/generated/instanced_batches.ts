/**
 * Instanced batches of generated content (M11 contract §11.3, §11.4, REN-18): one `InstancedMesh`
 * per (mesh key, part) per owner Entity, drawn with the family's `generatedInstanced` toy
 * material (vertex colors, sway, instance tint, distance fade).
 *
 * - `instanceMatrix` from the 5-float transforms; `instanceTint`, `instancePhase` (the rank, or
 *   `NO_FADE_PHASE` for Kit Grids) and `instanceOrigin` per instance (`instance_data.ts`).
 * - Density: instances are sorted by rank, so `count = densityCount(ranks, decorDensity)`; a
 *   Quality switch changes `count` only (no new buffers, no regeneration).
 * - Each Frame the owner's transform (minus the Floating Origin) places its meshes.
 * - Thinned decor (scatter placements) casts no shadow, like the felt tufts; the rest does.
 *
 * @module
 */

import type { EntityId, Vec3, World } from "@toyart/core";
import type { Scene, ThreeModule } from "../three_types.ts";
import type { GeneratedMaterialSource } from "../materials/toy_materials.ts";
import { type InstancedMesh, type ThreeWithExtras, withExtras } from "../particles/three_extras.ts";
import type { Material } from "../three_types.ts";
import { disposeDrawGeometry, drawGeometry } from "./generated_geometry.ts";
import type { GeneratedMeshCache, MeshEntry } from "./generated_mesh_cache.ts";
import type { GeneratedOwner, GeneratedPlacement } from "./generated_types.ts";
import { densityCount, instanceArrays } from "./instance_data.ts";
import {
  INSTANCE_ORIGIN_ATTRIBUTE,
  INSTANCE_PHASE_ATTRIBUTE,
  INSTANCE_TINT_ATTRIBUTE,
  NO_FADE_PHASE,
} from "./generated_vertex.ts";

/** A placement whose mesh is colored and ready to draw. */
export interface ReadyPlacement {
  readonly placement: GeneratedPlacement;
  readonly entry: MeshEntry;
}

interface InstancedDraw {
  readonly entry: MeshEntry;
  readonly mesh: InstancedMesh;
  readonly material: Material;
  readonly ranks: Float32Array;
  readonly thins: boolean;
}

interface OwnerDraws {
  readonly owner: GeneratedOwner;
  readonly draws: InstancedDraw[];
  /** The cache acquisitions the draws hold (one per placement). */
  readonly entries: readonly MeshEntry[];
}

/** The instanced batches of one backend (see the module doc). */
export class InstancedBatches {
  readonly #three: ThreeWithExtras;
  readonly #world: World;
  readonly #scene: Scene;
  readonly #materials: GeneratedMaterialSource;
  readonly #cache: GeneratedMeshCache;
  readonly #owners = new Map<EntityId, OwnerDraws>();
  #density: number;

  constructor(
    three: ThreeModule,
    world: World,
    scene: Scene,
    materials: GeneratedMaterialSource,
    cache: GeneratedMeshCache,
    decorDensity: number,
  ) {
    this.#cache = cache;
    this.#three = withExtras(three);
    this.#world = world;
    this.#scene = scene;
    this.#materials = materials;
    this.#density = decorDensity;
  }

  /** The decor density in effect. */
  get decorDensity(): number {
    return this.#density;
  }

  /**
   * Replaces an owner's instanced draws with one per (placement, part). Takes over the cache
   * acquisition of every ready entry (released with the draws).
   */
  show(owner: GeneratedOwner, ready: readonly ReadyPlacement[]): void {
    this.remove(owner.id);
    const draws: InstancedDraw[] = [];
    for (const { placement, entry } of ready) {
      for (const part of entry.parts) draws.push(this.#createDraw(owner, placement, part, entry));
    }
    const entries = ready.map((item) => item.entry);
    if (entries.length > 0) this.#owners.set(owner.id, { owner, draws, entries });
  }

  /** Removes an owner's draws. */
  remove(owner: EntityId): void {
    const drawn = this.#owners.get(owner);
    if (drawn === undefined) return;
    this.#owners.delete(owner);
    for (const draw of drawn.draws) {
      draw.mesh.removeFromParent();
      disposeDrawGeometry(draw.mesh.geometry, draw.entry.users <= 1);
      this.#materials.release(draw.material);
    }
    for (const entry of drawn.entries) this.#cache.release(entry);
  }

  /** The draws of an owner (tests, debugging). */
  meshesOf(owner: EntityId): readonly InstancedMesh[] {
    return this.#owners.get(owner)?.draws.map((draw) => draw.mesh) ?? [];
  }

  /** Quality switch: sets every thinned batch's `count` for a new decor density. */
  setDecorDensity(density: number): void {
    if (density === this.#density) return;
    this.#density = density;
    for (const { draws } of this.#owners.values()) {
      for (const draw of draws) draw.mesh.count = densityCount(draw.ranks, density, draw.thins);
    }
  }

  /** Each Frame: places every owner's meshes by its transform, minus the Floating Origin. */
  sync(origin: Readonly<Vec3>): void {
    for (const { owner, draws } of this.#owners.values()) {
      const { position, rotation, scale } = owner.transform;
      const hidden = this.#world.has(owner, "hidden");
      for (let index = 0; index < draws.length; index++) {
        const mesh = draws[index].mesh;
        mesh.position.set(position.x - origin.x, position.y - origin.y, position.z - origin.z);
        mesh.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
        mesh.scale.set(scale.x, scale.y, scale.z);
        mesh.visible = !hidden;
      }
    }
  }

  /** Writes the batches, instances held and instances drawn after density. Allocation-free. */
  writeCounts(out: { batches: number; instances: number; visibleInstances: number }): void {
    let batches = 0, instances = 0, visibleInstances = 0;
    for (const { draws } of this.#owners.values()) {
      for (let index = 0; index < draws.length; index++) {
        const draw = draws[index];
        batches++;
        instances += draw.ranks.length;
        visibleInstances += draw.mesh.count;
      }
    }
    out.batches = batches;
    out.instances = instances;
    out.visibleInstances = visibleInstances;
  }

  /** Removes every draw. */
  dispose(): void {
    for (const owner of [...this.#owners.keys()]) this.remove(owner);
  }

  #createDraw(
    owner: GeneratedOwner,
    placement: GeneratedPlacement,
    part: MeshEntry["parts"][number],
    entry: MeshEntry,
  ): InstancedDraw {
    const three = this.#three;
    const data = instanceArrays(placement.transforms, placement.tints, placement.ranks);
    if (!placement.fades) data.phases.fill(NO_FADE_PHASE);
    const geometry = drawGeometry(three as unknown as ThreeModule, part, true);
    geometry.setAttribute(
      INSTANCE_TINT_ATTRIBUTE,
      new three.InstancedBufferAttribute(data.tints, 2),
    );
    geometry.setAttribute(
      INSTANCE_PHASE_ATTRIBUTE,
      new three.InstancedBufferAttribute(data.phases, 1),
    );
    geometry.setAttribute(
      INSTANCE_ORIGIN_ATTRIBUTE,
      new three.InstancedBufferAttribute(data.origins, 3),
    );
    const material = this.#materials.acquire(part.family, true);
    const mesh = new three.InstancedMesh(geometry, material, Math.max(1, data.count));
    mesh.instanceMatrix.array.set(data.matrices);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.count = densityCount(placement.ranks, this.#density, placement.thins);
    mesh.name = `generated:${owner.id}:${entry.key}:${part.family}`;
    mesh.userData.entityId = owner.id;
    mesh.castShadow = !placement.thins;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    this.#scene.add(mesh as never);
    return { entry, mesh, material, ranks: placement.ranks, thins: placement.thins };
  }
}
