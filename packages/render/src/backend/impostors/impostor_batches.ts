/**
 * Impostor card batches (REN-39; M21 contract §13): one instanced draw per species and Chunk
 * (64 m cells of the render-space ground). Each Frame the caller adds the instances that draw as
 * cards (`add`), then `end` writes every batch's instance count and hides the batches left empty.
 * Buffers grow (doubling) only when a batch outgrows them; otherwise a Frame allocates nothing.
 *
 * @module
 */

import type { Any } from "../grass/grass_material.ts";
import {
  createImpostorCardMaterial,
  IMPOSTOR_CENTRE_ATTRIBUTE,
  IMPOSTOR_FADE_ATTRIBUTE,
} from "./impostor_card_material.ts";

/** Edge of the cells batches are grouped by, m (an Open World Chunk). */
export const IMPOSTOR_BATCH_CELL_M = 64;

/** One species' baked look, shared by its batches. */
export interface ImpostorSpeciesLook {
  /** The atlas texture: a baked render target's texture, or one uploaded from the cache. */
  readonly texture: Any;
  /** Card half edge, m. */
  readonly radius: number;
}

/** One species' batch in one cell. */
interface Batch {
  readonly mesh: Any;
  readonly material: Any;
  centres: Any;
  fades: Any;
  capacity: number;
  count: number;
}

/** The batches of one species. */
interface SpeciesBatches {
  look: ImpostorSpeciesLook;
  readonly byCell: Map<number, Batch>;
  readonly list: Batch[];
  /** Uniforms shared by the species' materials. */
  readonly radius: Any;
  readonly atlasNode: { value: Any };
}

/** The card batches of one backend. */
export class ImpostorBatches {
  /** Instances drawn as cards by the last {@link end}. */
  instances = 0;
  readonly #three: Any;
  readonly #scene: Any;
  readonly #species = new Map<string, SpeciesBatches>();
  readonly #speciesList: SpeciesBatches[] = [];

  readonly #topDown: boolean;

  /**
   * `topDown`: the atlases were rendered by the WebGPU backend, whose render targets hold each
   * view top row first (`renderer.backend.isWebGPUBackend`); WebGL2 holds them bottom row first.
   */
  constructor(three: Any, scene: Any, topDown: boolean) {
    this.#three = three;
    this.#scene = scene;
    this.#topDown = topDown;
  }

  /** Registers (or re-points after a re-bake) a species' look. */
  setSpecies(key: string, look: ImpostorSpeciesLook): void {
    const known = this.#species.get(key);
    if (known !== undefined) {
      known.look = look;
      known.radius.value = look.radius;
      known.atlasNode.value = look.texture;
      return;
    }
    const T = this.#three.TSL;
    const atlasNode = T.texture(look.texture);
    const species: SpeciesBatches = {
      look,
      byCell: new Map(),
      list: [],
      radius: T.uniform(look.radius),
      atlasNode,
    };
    this.#species.set(key, species);
    this.#speciesList.push(species);
  }

  /** Starts a Frame: every batch empties. */
  begin(): void {
    for (let s = 0; s < this.#speciesList.length; s++) {
      const list = this.#speciesList[s].list;
      for (let b = 0; b < list.length; b++) list[b].count = 0;
    }
    this.instances = 0;
  }

  /** Adds an instance of `key` at render-space (x, y, z) with card share `fade` (0 … 1]. */
  add(key: string, x: number, y: number, z: number, fade: number): void {
    const species = this.#species.get(key);
    if (species === undefined) return;
    const cell = (Math.floor(x / IMPOSTOR_BATCH_CELL_M) + 32768) * 65536 +
      (Math.floor(z / IMPOSTOR_BATCH_CELL_M) + 32768);
    let batch = species.byCell.get(cell);
    if (batch === undefined) {
      batch = this.#createBatch(species);
      species.byCell.set(cell, batch);
      species.list.push(batch);
    }
    if (batch.count >= batch.capacity) this.#grow(batch, batch.capacity * 2);
    const i = batch.count++;
    batch.centres.array[i * 3] = x;
    batch.centres.array[i * 3 + 1] = y;
    batch.centres.array[i * 3 + 2] = z;
    batch.fades.array[i] = fade;
    this.instances++;
  }

  /** Ends a Frame: uploads the instances and hides empty batches. */
  end(): void {
    for (let s = 0; s < this.#speciesList.length; s++) {
      const list = this.#speciesList[s].list;
      for (let b = 0; b < list.length; b++) {
        const batch = list[b];
        batch.mesh.geometry.instanceCount = batch.count;
        batch.mesh.visible = batch.count > 0;
        if (batch.count === 0) continue;
        batch.centres.needsUpdate = true;
        batch.fades.needsUpdate = true;
      }
    }
  }

  /** Removes every batch. */
  dispose(): void {
    for (const species of this.#speciesList) {
      for (const batch of species.list) {
        batch.mesh.removeFromParent();
        batch.mesh.geometry.dispose();
        batch.material.dispose();
      }
    }
    this.#species.clear();
    this.#speciesList.length = 0;
  }

  #createBatch(species: SpeciesBatches): Batch {
    const three = this.#three;
    const geometry = new three.InstancedBufferGeometry();
    geometry.setAttribute(
      "position",
      new three.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3),
    );
    geometry.setIndex([0, 1, 2, 2, 1, 3]);
    const material = createImpostorCardMaterial(three, {
      atlas: species.atlasNode,
      topDown: this.#topDown,
      radius: species.radius,
    });
    const mesh = new three.Mesh(geometry, material);
    mesh.name = "toyart:impostorCards";
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.matrixAutoUpdate = false;
    this.#scene.add(mesh);
    const batch: Batch = { mesh, material, centres: null, fades: null, capacity: 0, count: 0 };
    this.#grow(batch, 16);
    return batch;
  }

  #grow(batch: Batch, capacity: number): void {
    const three = this.#three;
    const centres = new three.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    const fades = new three.InstancedBufferAttribute(new Float32Array(capacity), 1);
    if (batch.centres !== null) {
      centres.array.set(batch.centres.array);
      fades.array.set(batch.fades.array);
    }
    batch.mesh.geometry.setAttribute(IMPOSTOR_CENTRE_ATTRIBUTE, centres);
    batch.mesh.geometry.setAttribute(IMPOSTOR_FADE_ATTRIBUTE, fades);
    batch.centres = centres;
    batch.fades = fades;
    batch.capacity = capacity;
  }
}
