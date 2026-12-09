/**
 * Shared Face Decal materials (M21 contract §15.4): one face material per (face atlas, ink),
 * counted like the atlas textures (`face_atlas.ts`), so every figure with the same face draws
 * through one material and a figure spawned in play with a face already drawn builds no node
 * material. Each figure's expression is a per-object value on its decal mesh
 * (`userData[FACE_CELL_KEY]`, `face_material.ts`).
 *
 * @module
 */

import type { ToyFigureFaceAtlas } from "../../figures/toy_figure_models.ts";
import type { MeshBasicNodeMaterial } from "../three_types_materials.ts";
import type { ThreeModule } from "../three_types.ts";
import type { FaceAtlases } from "./face_atlas.ts";
import { createFaceMaterial } from "./face_material.ts";

interface MaterialEntry {
  readonly material: MeshBasicNodeMaterial;
  readonly atlasKey: string;
  count: number;
}

/** A face material in use; release it by its `key`. */
export interface FaceMaterialLease {
  readonly key: string;
  readonly material: MeshBasicNodeMaterial;
}

/** Counted face materials by (atlas cache key, ink). */
export class FaceMaterials {
  readonly #three: ThreeModule;
  readonly #atlases: FaceAtlases;
  readonly #entries = new Map<string, MaterialEntry>();

  constructor(three: ThreeModule, atlases: FaceAtlases) {
    this.#three = three;
    this.#atlases = atlases;
  }

  /** The material of `atlas` in `ink` (built on first use); pair with {@link release}. */
  acquire(atlas: ToyFigureFaceAtlas, ink: string): FaceMaterialLease {
    const key = `${atlas.key}|${ink}`;
    let entry = this.#entries.get(key);
    if (entry === undefined) {
      const texture = this.#atlases.acquire(atlas);
      entry = {
        material: createFaceMaterial(this.#three, texture, ink),
        atlasKey: atlas.key,
        count: 0,
      };
      this.#entries.set(key, entry);
    }
    entry.count++;
    return { key, material: entry.material };
  }

  /** Drops one use of `key`; the last one frees the material and its atlas use. */
  release(key: string): void {
    const entry = this.#entries.get(key);
    if (entry === undefined) return;
    entry.count--;
    if (entry.count > 0) return;
    entry.material.dispose();
    this.#atlases.release(entry.atlasKey);
    this.#entries.delete(key);
  }

  /** Face materials alive (tests, stats). */
  get size(): number {
    return this.#entries.size;
  }

  /** Frees every material (the atlases are freed by their owner). */
  dispose(): void {
    for (const entry of this.#entries.values()) entry.material.dispose();
    this.#entries.clear();
  }
}
