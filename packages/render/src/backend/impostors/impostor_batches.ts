/**
 * Impostor card batches (REN-39; M21 contract §13): one instanced draw per species (since M23
 * §4.5, ADR 0142: cards are never frustum-culled, so the 64 m cells M21 grouped them by only
 * multiplied draws; {@link IMPOSTOR_BATCH_CELL_M} stays for the Owner Batches, whose mesh draws
 * are culled per cell). Each Frame the caller adds the instances that draw as cards (`add`), then
 * `end` writes every batch's instance count and hides the batches left empty. Buffers grow
 * (doubling) only when a batch outgrows them; otherwise a Frame allocates nothing. Card centres
 * are render space (relative to the Floating Origin), written every Frame, so a recenter moves
 * them with everything else.
 *
 * - One card material per species (the atlas and radius are the species' uniforms), so a species
 *   that first shows a card in play builds a geometry, never a node material.
 * - A batch left empty for {@link IMPOSTOR_BATCH_IDLE_FRAMES} Frames is removed (the camera moved
 *   on), so an Open World session does not collect hidden batches the Frame walks.
 * - `userData.toyartMaxInstanceScale` holds the card radius (M23 §5.2; cards cast no shadow).
 * - {@link ImpostorBatches.removeSpecies} drops a species no Entity uses any more.
 *
 * @module
 */

import type { Any } from "../grass/grass_material.ts";
import { tagRenderPass } from "../passes/render_pass_tags.ts";
import { MAX_INSTANCE_SCALE_USER_DATA } from "./owner_batch.ts";
import {
  createImpostorCardMaterial,
  IMPOSTOR_CENTRE_ATTRIBUTE,
  IMPOSTOR_FADE_ATTRIBUTE,
  type ImpostorCardUniforms,
} from "./impostor_card_material.ts";

/** Edge of the cells Owner Batches are grouped by, m (an Open World Chunk; M23 §4.1). */
export const IMPOSTOR_BATCH_CELL_M = 64;

/** Frames a batch stays empty before it is removed (about 5 s at 60 Hz). */
export const IMPOSTOR_BATCH_IDLE_FRAMES = 300;

/**
 * One card instance to add: render-space centre and card share. A reusable record (an instance of
 * its own class): passed as call arguments, the doubles would be boxed whenever the call is not
 * inlined, an allocation per card per Frame (M21 I7).
 */
export class ImpostorCard {
  x = 0.5;
  y = 0.5;
  z = 0.5;
  /** Card share (0 … 1]. */
  fade = 0.5;
}

/** One species' baked look, shared by its batches. */
export interface ImpostorSpeciesLook {
  /** The atlas texture: a baked render target's texture, or one uploaded from the cache. */
  readonly texture: Any;
  /** Card half edge, m. */
  readonly radius: number;
}

/** Builds a species' card material (tests pass a stand-in). */
export type ImpostorCardMaterialFactory = (three: Any, uniforms: ImpostorCardUniforms) => Any;

/** One species' card batch. */
interface Batch {
  readonly mesh: Any;
  centres: Any;
  fades: Any;
  capacity: number;
  count: number;
  /** Consecutive Frames the batch drew nothing. */
  idleFrames: number;
}

/** The batches of one species. */
interface SpeciesBatches {
  readonly key: string;
  look: ImpostorSpeciesLook;
  /** The species' batch; null before its first card or after it idled out. */
  batch: Batch | null;
  /** Uniforms of the species' material. */
  readonly radius: Any;
  readonly atlasNode: { value: Any };
  readonly material: Any;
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
  readonly #createMaterial: ImpostorCardMaterialFactory;

  /**
   * `topDown`: the atlases were rendered by the WebGPU backend, whose render targets hold each
   * view top row first (`renderer.backend.isWebGPUBackend`); WebGL2 holds them bottom row first.
   */
  constructor(
    three: Any,
    scene: Any,
    topDown: boolean,
    createMaterial: ImpostorCardMaterialFactory = createImpostorCardMaterial,
  ) {
    this.#three = three;
    this.#scene = scene;
    this.#topDown = topDown;
    this.#createMaterial = createMaterial;
  }

  /** Batches alive over every species (tests, debugging). */
  get batchCount(): number {
    let count = 0;
    for (const species of this.#speciesList) if (species.batch !== null) count++;
    return count;
  }

  /** Card materials alive, one per species (tests, debugging). */
  get materialCount(): number {
    return this.#speciesList.length;
  }

  /** Registers (or re-points after a re-bake) a species' look. */
  setSpecies(key: string, look: ImpostorSpeciesLook): void {
    const known = this.#species.get(key);
    if (known !== undefined) {
      known.look = look;
      known.radius.value = look.radius;
      known.atlasNode.value = look.texture;
      if (known.batch !== null) {
        known.batch.mesh.userData[MAX_INSTANCE_SCALE_USER_DATA] = look.radius;
      }
      return;
    }
    const T = this.#three.TSL;
    const atlasNode = T.texture(look.texture);
    const radius = T.uniform(look.radius);
    const material = this.#createMaterial(this.#three, {
      atlas: atlasNode,
      topDown: this.#topDown,
      radius,
    });
    const species: SpeciesBatches = {
      key,
      look,
      batch: null,
      radius,
      atlasNode,
      material,
    };
    this.#species.set(key, species);
    this.#speciesList.push(species);
  }

  /** Removes a species' batches and frees its material (no Entity draws it any more). */
  removeSpecies(key: string): void {
    const species = this.#species.get(key);
    if (species === undefined) return;
    if (species.batch !== null) this.#disposeBatch(species.batch);
    species.material.dispose();
    this.#species.delete(key);
    this.#speciesList.splice(this.#speciesList.indexOf(species), 1);
  }

  /** Starts a Frame: every batch empties. */
  begin(): void {
    for (let s = 0; s < this.#speciesList.length; s++) {
      const batch = this.#speciesList[s].batch;
      if (batch !== null) batch.count = 0;
    }
    this.instances = 0;
  }

  /** Adds an instance of `key` at render-space `card` (x, y, z) with card share `card.fade` (0 … 1]. */
  add(key: string, card: Readonly<ImpostorCard>): void {
    const species = this.#species.get(key);
    if (species === undefined) return;
    const { x, y, z } = card;
    let batch = species.batch;
    if (batch === null) batch = species.batch = this.#createBatch(species);
    if (batch.count >= batch.capacity) this.#grow(batch, batch.capacity * 2);
    const i = batch.count++;
    batch.centres.array[i * 3] = x;
    batch.centres.array[i * 3 + 1] = y;
    batch.centres.array[i * 3 + 2] = z;
    batch.fades.array[i] = card.fade;
    this.instances++;
  }

  /** Ends a Frame: uploads the instances, hides empty batches and removes long-idle ones. */
  end(): void {
    for (let s = 0; s < this.#speciesList.length; s++) {
      const species = this.#speciesList[s];
      const batch = species.batch;
      if (batch === null) continue;
      batch.mesh.geometry.instanceCount = batch.count;
      batch.mesh.visible = batch.count > 0;
      if (batch.count === 0) {
        if (++batch.idleFrames < IMPOSTOR_BATCH_IDLE_FRAMES) continue;
        this.#disposeBatch(batch);
        species.batch = null;
        continue;
      }
      batch.idleFrames = 0;
      batch.centres.needsUpdate = true;
      batch.fades.needsUpdate = true;
    }
  }

  /** Removes every batch and material. */
  dispose(): void {
    for (const species of this.#speciesList) {
      if (species.batch !== null) this.#disposeBatch(species.batch);
      species.material.dispose();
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
    const mesh = new three.Mesh(geometry, species.material);
    mesh.name = "toyart:impostorCards";
    tagRenderPass(mesh, "impostor"); // M24 §4.2
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.matrixAutoUpdate = false;
    mesh.userData[MAX_INSTANCE_SCALE_USER_DATA] = species.look.radius;
    this.#scene.add(mesh);
    const batch: Batch = {
      mesh,
      centres: null,
      fades: null,
      capacity: 0,
      count: 0,
      idleFrames: 0,
    };
    this.#grow(batch, 16);
    return batch;
  }

  #disposeBatch(batch: Batch): void {
    batch.mesh.removeFromParent();
    batch.mesh.geometry.dispose();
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
