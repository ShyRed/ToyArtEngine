/**
 * The Impostors of one backend (REN-39; M21 contract §13): bakes each species once its meshes are
 * drawn (one species per Frame), re-bakes every species when the key light has turned more than
 * 15° (`impostorsNeedRebake`), and each Frame moves the instances beyond `impostorDistanceM ×
 * drawDistanceScale` from their meshes to their species' card batch, both drawing over the
 * `IMPOSTOR_FADE_M` band (`impostorFade`). The Level warm-up bakes every species whose meshes
 * are drawn at once (`bakePending`, M21 §9.1 step 2), inside its recompile-guard exemption.
 *
 * - Implementation note (N): an instance is an Entity with an Impostor Recipe (its drawn meshes
 *   swap as one). Over the fade band the cards dither in while the mesh stays whole, and the mesh
 *   is hidden once the card covers fully; dithering the mesh side needs a fade input in the
 *   generated content's toy material graph, which this stream does not own. Atlases are baked on
 *   the GPU at load and not stored in the Generation Cache.
 *
 * @module
 */

import type { World } from "@toyart/core";
import {
  ImpostorDraw,
  impostorDraw,
  impostorFade,
  impostorStartM,
} from "../../impostors/impostor_fade.ts";
import type { ImpostorStats } from "../../impostors/impostor_types.ts";
import { impostorsNeedRebake } from "../../impostors/impostor_rebake.ts";
import type { QualitySettings } from "../../quality.ts";
import type { Any } from "../grass/grass_material.ts";
import { atlasBytes, createImpostorAtlas } from "./impostor_atlas.ts";
import { nextImpostorToBake } from "./impostor_bake_queue.ts";
import { bakeImpostor } from "./impostor_baker.ts";
import { ImpostorBatches } from "./impostor_batches.ts";
import { ImpostorOwners } from "./impostor_owners.ts";

/** Frames between scans of the scene for owners whose meshes are not found yet. */
const MESH_SCAN_INTERVAL = 30;

/** A baked (or waiting) species. */
interface Species {
  readonly key: string;
  atlas: Any | null;
  viewSize: number;
  /** Card centre relative to the owner's position at bake time. */
  offset: { x: number; y: number; z: number };
  radius: number;
  baked: boolean;
}

type MutableImpostorStats = { -readonly [K in keyof ImpostorStats]: ImpostorStats[K] };

/** The Impostors of one backend (see the module doc). */
export class ImpostorRenderer {
  readonly stats: MutableImpostorStats = { species: 0, instances: 0, atlasBytes: 0, bakedMs: 0 };
  readonly #three: Any;
  readonly #renderer: Any;
  readonly #scene: Any;
  readonly #world: World;
  readonly #owners: ImpostorOwners;
  readonly #batches: ImpostorBatches;
  readonly #species = new Map<string, Species>();
  #settings: QualitySettings;
  #frame = 0;
  #keyCache: Any = null;
  readonly #bakedKey = { x: 0, y: -1, z: 0 };
  readonly #key = { x: 0, y: -1, z: 0 };

  constructor(three: Any, renderer: Any, scene: Any, world: World, settings: QualitySettings) {
    this.#three = three;
    this.#renderer = renderer;
    this.#scene = scene;
    this.#world = world;
    this.#settings = settings;
    this.#owners = new ImpostorOwners(world);
    this.#batches = new ImpostorBatches(
      three,
      scene,
      renderer.backend?.isWebGPUBackend === true,
    );
  }

  start(): void {
    this.#owners.start();
  }

  /** A Quality switch: a new view size re-bakes; the distance applies from the next Frame. */
  applyQuality(settings: QualitySettings): void {
    this.#settings = settings;
    for (const species of this.#species.values()) {
      if (species.viewSize !== settings.impostorViewSize) species.baked = false;
    }
  }

  /** One Frame seen from `camera` (render space). */
  frame(camera: { readonly x: number; readonly y: number; readonly z: number } | null): void {
    const owners = this.#owners.list;
    this.#batches.begin();
    if (owners.length === 0 || camera === null) {
      this.#batches.end();
      this.stats.instances = 0;
      return;
    }
    if (this.#frame++ % MESH_SCAN_INTERVAL === 0) this.#owners.findMeshes(this.#scene);
    this.#checkKeyLight();
    this.#bakeOne();
    const origin = this.#world.resource("floatingOrigin").position;
    const start = impostorStartM(this.#settings);
    for (let i = 0; i < owners.length; i++) {
      const owner = owners[i];
      const species = this.#species.get(owner.species);
      if (species === undefined || species.atlas === null) continue;
      const position = owner.entity.transform.position;
      const x = position.x - origin.x + species.offset.x;
      const y = position.y - origin.y + species.offset.y;
      const z = position.z - origin.z + species.offset.z;
      const dx = x - camera.x, dy = y - camera.y, dz = z - camera.z;
      const fade = impostorFade(Math.sqrt(dx * dx + dy * dy + dz * dz), start);
      const draw = impostorDraw(fade);
      if (draw === ImpostorDraw.mesh) continue;
      this.#batches.add(owner.species, x, y, z, fade);
      if (draw === ImpostorDraw.card) {
        for (let m = 0; m < owner.meshes.length; m++) owner.meshes[m].visible = false;
      }
    }
    this.#batches.end();
    this.stats.instances = this.#batches.instances;
  }

  dispose(): void {
    this.#owners.dispose();
    this.#batches.dispose();
    for (const species of this.#species.values()) species.atlas?.dispose();
    this.#species.clear();
  }

  /**
   * The Level warm-up (M21 §9.1 step 2): finds the owners' meshes and bakes every species whose
   * meshes are drawn and not baked yet, lit by the current key light. Returns the species baked.
   */
  bakePending(): number {
    if (this.#owners.list.length === 0) return 0;
    this.#owners.findMeshes(this.#scene);
    this.#checkKeyLight();
    let baked = 0;
    while (this.#bakeOne()) baked++;
    return baked;
  }

  /** Bakes the first species that has meshes and is not baked yet; false when none is left. */
  #bakeOne(): boolean {
    const next = nextImpostorToBake(this.#owners.list, this.#species, this.#createSpecies);
    if (next === null) return false;
    this.#bake(next.species, next.owner.meshes, next.owner.entity.transform.position);
    return true;
  }

  readonly #createSpecies = (key: string): Species => {
    this.stats.species = this.#species.size + 1;
    return { key, atlas: null, viewSize: 0, offset: { x: 0, y: 0, z: 0 }, radius: 0, baked: false };
  };

  #bake(species: Species, meshes: readonly Any[], at: { x: number; y: number; z: number }): void {
    const started = performance.now();
    const viewSize = this.#settings.impostorViewSize;
    if (species.atlas === null || species.viewSize !== viewSize) {
      if (species.atlas !== null) this.stats.atlasBytes -= atlasBytes(species.viewSize);
      species.atlas?.dispose();
      species.atlas = createImpostorAtlas(this.#three, viewSize);
      species.viewSize = viewSize;
      this.stats.atlasBytes += atlasBytes(viewSize);
    }
    const light = this.#keyLight();
    const bounds = bakeImpostor(
      this.#three,
      this.#renderer,
      meshes,
      light,
      species.atlas,
      viewSize,
    );
    species.baked = true;
    if (bounds !== null) {
      const origin = this.#world.resource("floatingOrigin").position;
      species.offset = {
        x: bounds.centre.x - (at.x - origin.x),
        y: bounds.centre.y - (at.y - origin.y),
        z: bounds.centre.z - (at.z - origin.z),
      };
      species.radius = bounds.radius;
      this.#batches.setSpecies(species.key, { atlas: species.atlas, radius: bounds.radius });
    }
    this.#bakedKey.x = this.#key.x;
    this.#bakedKey.y = this.#key.y;
    this.#bakedKey.z = this.#key.z;
    this.stats.bakedMs += performance.now() - started;
  }

  /** Marks every species for a re-bake when the key light turned more than 15°. */
  #checkKeyLight(): void {
    const key = this.#keyObject();
    if (key === undefined || key === null) return;
    this.#key.x = key.target.position.x - key.position.x;
    this.#key.y = key.target.position.y - key.position.y;
    this.#key.z = key.target.position.z - key.position.z;
    if (!impostorsNeedRebake(this.#bakedKey, this.#key)) return;
    for (const species of this.#species.values()) species.baked = false;
  }

  /** The lighting rig's key light (found once; found again after it left the scene). */
  #keyObject(): Any {
    if (this.#keyCache === null || this.#keyCache.parent === null) {
      this.#keyCache = this.#scene.getObjectByName?.("toyart:keyLight") ?? null;
    }
    return this.#keyCache;
  }

  /** The key light the views are lit by (a soft top light without the rig's key light). */
  #keyLight() {
    const key = this.#keyObject();
    if (key === undefined || key === null) {
      return { direction: { x: -0.4, y: -1, z: -0.3 }, color: 0xffffff, intensity: 2, ambient: 1 };
    }
    return { direction: this.#key, color: key.color, intensity: key.intensity, ambient: 1 };
  }
}
