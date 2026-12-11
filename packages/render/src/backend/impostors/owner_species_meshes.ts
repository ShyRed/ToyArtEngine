/**
 * The bake source of an Impostor species (M23 §4.2 `speciesMeshes`): one owner's meshes, built
 * apart from the Owner Batches, which hold many owners in cell space. One instanced mesh per
 * placement and part with that owner's instances, `ownerState` zeros (whole and shown) and no
 * distance fade, at the owner's rotation and scale but at the render-space origin: the baker
 * measures the species' card offset from the owner's pivot. Never added to the scene (the baker
 * copies them into its private scene).
 *
 * Built on the first request and kept until an owner of the species changes, so a species that
 * bakes in several steps reads the same meshes. A running bake {@link SpeciesMeshes.hold}s them:
 * its copies share their geometry and materials, so an owner change while it runs only forgets
 * them (the next request builds anew) and frees them when the bake lets go.
 *
 * @module
 */

import type { MeshEntry } from "../generated/generated_mesh_cache.ts";
import { disposeDrawGeometry, drawGeometry } from "../generated/generated_geometry.ts";
import type { GeneratedOwner } from "../generated/generated_types.ts";
import type { ReadyPlacement } from "../generated/instanced_batches.ts";
import { instanceArrays } from "../generated/instance_data.ts";
import {
  INSTANCE_ORIGIN_ATTRIBUTE,
  INSTANCE_TINT_ATTRIBUTE,
  OWNER_STATE_ATTRIBUTE,
  OWNER_STATE_FLOATS,
  ownerStateArray,
} from "../generated/generated_attributes.ts";
import { NO_FADE_PHASE } from "../generated/generated_vertex.ts";
import type { Any } from "../grass/grass_material.ts";
import type { GeneratedMaterialSource } from "../materials/toy_materials.ts";
import type { Material, Mesh } from "../three_types.ts";

/** What the bake meshes need. */
export interface SpeciesMeshesContext {
  readonly three: Any;
  readonly materials: GeneratedMaterialSource;
  /** Takes one more reference on a species mesh entry. */
  readonly acquire: (entry: MeshEntry) => MeshEntry;
  /** Gives one back. */
  readonly release: (entry: MeshEntry) => void;
}

/** The owner a species' bake meshes are built from. */
export interface SpeciesSource {
  readonly owner: GeneratedOwner;
  readonly placements: readonly ReadyPlacement[];
}

interface Built {
  readonly meshes: Mesh[];
  readonly draws: { readonly mesh: Any; readonly material: Material; readonly entry: MeshEntry }[];
}

/** The bake meshes of every species asked for (see the module doc). */
export class SpeciesMeshes {
  readonly #context: SpeciesMeshesContext;
  readonly #built = new Map<string, Built>();
  /** The meshes a running bake holds, and whether they were invalidated meanwhile. */
  #held: Built | null = null;
  #heldStale = false;

  constructor(context: SpeciesMeshesContext) {
    this.#context = context;
  }

  /** The species' bake meshes from `source` (built once, until {@link invalidate}). */
  meshesOf(species: string, source: SpeciesSource): readonly Mesh[] {
    let built = this.#built.get(species);
    if (built === undefined) {
      built = this.#build(source);
      this.#built.set(species, built);
    }
    return built.meshes;
  }

  /**
   * Holds the species' built meshes for a bake that draws copies of them; the returned function
   * lets go (idempotent), freeing them if they were invalidated meanwhile. One bake at a time:
   * holding lets go of the previous hold.
   */
  hold(species: string): () => void {
    this.#letGo();
    const built = this.#built.get(species);
    if (built === undefined) return () => {};
    this.#held = built;
    this.#heldStale = false;
    return () => {
      if (this.#held === built) this.#letGo();
    };
  }

  /**
   * Forgets the species' bake meshes (an owner of it changed) and frees them, unless a bake holds
   * them: then they are freed when it lets go.
   */
  invalidate(species: string): void {
    const built = this.#built.get(species);
    if (built === undefined) return;
    this.#built.delete(species);
    if (built === this.#held) this.#heldStale = true;
    else this.#free(built);
  }

  /** Frees every species' bake meshes, held ones too. */
  dispose(): void {
    for (const species of [...this.#built.keys()]) this.invalidate(species);
    if (this.#held !== null) {
      this.#heldStale = true;
      this.#letGo();
    }
  }

  #letGo(): void {
    const held = this.#held;
    if (held === null) return;
    this.#held = null;
    if (this.#heldStale) this.#free(held);
    this.#heldStale = false;
  }

  #free(built: Built): void {
    for (const draw of built.draws) {
      disposeDrawGeometry(draw.mesh.geometry, draw.entry.users <= 1);
      this.#context.materials.release(draw.material);
      this.#context.release(draw.entry);
    }
  }

  #build(source: SpeciesSource): Built {
    const { three, materials } = this.#context;
    const { rotation, scale } = source.owner.transform;
    const built: Built = { meshes: [], draws: [] };
    for (const { placement, entry } of source.placements) {
      const data = instanceArrays(
        placement.transforms,
        placement.tints,
        placement.ranks,
        placement.footprintScale ?? 1,
      );
      data.phases.fill(NO_FADE_PHASE);
      for (const part of entry.parts) {
        const geometry = drawGeometry(three, part, true);
        geometry.setAttribute(
          INSTANCE_TINT_ATTRIBUTE,
          new three.InstancedBufferAttribute(data.tints, 2),
        );
        geometry.setAttribute(
          INSTANCE_ORIGIN_ATTRIBUTE,
          new three.InstancedBufferAttribute(data.origins, 3),
        );
        geometry.setAttribute(
          OWNER_STATE_ATTRIBUTE,
          new three.InstancedBufferAttribute(ownerStateArray(data.phases), OWNER_STATE_FLOATS),
        );
        const material = materials.acquire(part.family, true, part.part.bake);
        const mesh = new three.InstancedMesh(geometry, material, Math.max(1, data.count));
        mesh.instanceMatrix.array.set(data.matrices);
        mesh.count = data.count;
        mesh.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
        mesh.scale.set(scale.x, scale.y, scale.z);
        mesh.name = `generated:ownerBake:${entry.key}`;
        built.meshes.push(mesh);
        built.draws.push({ mesh, material, entry: this.#context.acquire(entry) });
      }
    }
    return built;
  }
}
