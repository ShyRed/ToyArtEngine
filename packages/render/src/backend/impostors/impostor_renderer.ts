/**
 * The Impostors of one backend (REN-39; M21 contract §13): bakes each species once its meshes are
 * drawn (one species per Frame), re-bakes every species when the key light has turned more than
 * 15° (`impostorsNeedRebake`), and each Frame moves the instances beyond `impostorDistanceM ×
 * drawDistanceScale` from their meshes to their species' card batch, both drawing over the
 * `IMPOSTOR_FADE_M` band (`impostorFade`) with complementary dither: the cards through their
 * material, the meshes through the generated toy graphs' fade mask, fed per mesh by the
 * `ImpostorFadeValue` in `userData[IMPOSTOR_FADE_USER_DATA]` (`materials/impostor_fade_term.ts`).
 *
 * A bake asks the Generation Cache (`impostor` namespace, `impostor_cache.ts`) first; on a miss
 * the GPU bake's pixels are read back and stored, so the next load uploads them instead. The
 * Level warm-up asks the cache for every drawn species at once (`loadCached`), then bakes the
 * misses on the GPU (`bakePending`, M21 §9.1 step 2) inside its recompile-guard exemption.
 *
 * - Implementation note (N): an instance is an Entity with an Impostor Recipe (its drawn meshes
 *   swap as one).
 *
 * @module
 */

import type { World } from "@toyart/core";
import { IMPOSTOR_WARM_UP_FADE, impostorStartM } from "../../impostors/impostor_fade.ts";
import { IMPOSTOR_FADE_M, type ImpostorStats } from "../../impostors/impostor_types.ts";
import { impostorsNeedRebake, KeyDirectionValue } from "../../impostors/impostor_rebake.ts";
import type { QualitySettings } from "../../quality.ts";
import type { Any } from "../grass/grass_material.ts";
import { IMPOSTOR_FADE_USER_DATA, ImpostorFadeValue } from "../materials/impostor_fade_term.ts";
import { nextImpostorToBake } from "./impostor_bake_queue.ts";
import { bakeImpostor, type ImpostorLight } from "./impostor_baker.ts";
import { ImpostorBatches, ImpostorCard } from "./impostor_batches.ts";
import { type ImpostorAtlasStore, impostorCacheKey } from "./impostor_cache.ts";
import { ImpostorOwners } from "./impostor_owners.ts";
import { readBackAtlas, speciesLookKeyParts } from "./impostor_readback.ts";
import {
  applyCachedAtlas,
  disposeSpecies,
  invalidateSpecies,
  newSpecies,
  type Species,
  speciesAtlasBytes,
  speciesAtlasTexture,
  speciesBakeTarget,
} from "./impostor_species.ts";

/** Frames between scans of the scene for owners whose meshes are not found yet. */
const MESH_SCAN_INTERVAL = 30;

type MutableImpostorStats = { -readonly [K in keyof ImpostorStats]: ImpostorStats[K] };

/** What the renderer needs besides three, the renderer, the scene and the World. */
export interface ImpostorRendererOptions {
  readonly settings: QualitySettings;
  readonly backend: "webgpu" | "webgl2";
  /** The Generation Cache's `impostor` namespace; null bakes every species on the GPU. */
  readonly store: ImpostorAtlasStore | null;
}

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
  readonly #options: ImpostorRendererOptions;
  #settings: QualitySettings;
  /**
   * True during the Level warm-up's hidden Frames: every ready instance draws card and mesh
   * ({@link impostorFrameFade}), so the card pipeline compiles in the warm-up.
   */
  warmUp = false;
  #frame = 0;
  #keyCache: Any = null;
  readonly #bakedKey = new KeyDirectionValue(0, -1, 0);
  readonly #key = new KeyDirectionValue(0, -1, 0);
  /** The card {@link frame} adds (a record: no boxed call arguments per owner, M21 I7). */
  readonly #card = new ImpostorCard();

  constructor(
    three: Any,
    renderer: Any,
    scene: Any,
    world: World,
    options: ImpostorRendererOptions,
  ) {
    this.#three = three;
    this.#renderer = renderer;
    this.#scene = scene;
    this.#world = world;
    this.#options = options;
    this.#settings = options.settings;
    this.#owners = new ImpostorOwners(world);
    this.#batches = new ImpostorBatches(three, scene, options.backend === "webgpu");
  }

  start(): void {
    this.#owners.start();
  }

  /** A Quality switch: a new view size re-bakes; the distance applies from the next Frame. */
  applyQuality(settings: QualitySettings): void {
    this.#settings = settings;
    for (const species of this.#species.values()) {
      if (species.viewSize !== settings.impostorViewSize) invalidateSpecies(species);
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
    this.#bakeOne(true);
    const origin = this.#world.resource("floatingOrigin").position;
    const start = impostorStartM(this.#settings);
    // Read once, before the loop: a module constant or field load merged into the per-owner fade
    // makes V8 keep the fade as a boxed value (M21 I7).
    const warmUpFade = this.warmUp ? IMPOSTOR_WARM_UP_FADE * 1 : -1;
    for (let i = 0; i < owners.length; i++) {
      const owner = owners[i];
      const species = this.#species.get(owner.species);
      const ready = species !== undefined && speciesAtlasTexture(species) !== null;
      let fade = 0;
      if (ready) {
        const position = owner.entity.transform.position;
        const x = position.x - origin.x + species.offset.x;
        const y = position.y - origin.y + species.offset.y;
        const z = position.z - origin.z + species.offset.z;
        const dx = x - camera.x, dy = y - camera.y, dz = z - camera.z;
        // `impostorFrameFade` written out: V8 boxes the double arguments and result of a call it
        // does not inline, an allocation per instance per Frame (M21 I7). The tests hold the two
        // equal (impostor_frame_fade_test.ts).
        const t = (Math.sqrt(dx * dx + dy * dy + dz * dz) - start) / IMPOSTOR_FADE_M;
        fade = warmUpFade >= 0 ? warmUpFade : t <= 0 ? 0 : t >= 1 ? 1 : t;
        if (fade > 0) {
          const card = this.#card;
          card.x = x;
          card.y = y;
          card.z = z;
          card.fade = fade;
          this.#batches.add(owner.species, card);
        }
      }
      // `impostorDraw(fade) === ImpostorDraw.card`, written out for the same reason.
      const cardOnly = fade >= 1;
      for (let m = 0; m < owner.meshes.length; m++) {
        const mesh = owner.meshes[m];
        // A holder per mesh (created once): a fractional number stored in userData would box.
        let holder = mesh.userData[IMPOSTOR_FADE_USER_DATA];
        if (!(holder instanceof ImpostorFadeValue)) {
          holder = new ImpostorFadeValue();
          mesh.userData[IMPOSTOR_FADE_USER_DATA] = holder;
        }
        holder.value = fade;
        if (cardOnly) mesh.visible = false;
      }
    }
    this.#batches.end();
    this.stats.instances = this.#batches.instances;
  }

  dispose(): void {
    this.#owners.dispose();
    this.#batches.dispose();
    for (const species of this.#species.values()) disposeSpecies(species);
    this.#species.clear();
  }

  /**
   * The Level warm-up, before compiling (M21 §9.1 step 1): finds the owners' meshes and asks the
   * Generation Cache for every species whose meshes are drawn; resolves once all answered, so
   * {@link bakePending} bakes only the misses.
   */
  async loadCached(): Promise<void> {
    if (this.#options.store === null || this.#owners.list.length === 0) return;
    this.#owners.findMeshes(this.#scene);
    this.#checkKeyLight();
    const loads: Promise<void>[] = [];
    for (const owner of this.#owners.list) {
      let species = this.#species.get(owner.species);
      if (species === undefined) {
        species = this.#createSpecies(owner.species);
        this.#species.set(owner.species, species);
      }
      if (species.baked || species.lookup !== "none" || owner.meshes.length === 0) continue;
      loads.push(this.#load(species, this.#cacheKey(species, this.#keyLight())!));
    }
    await Promise.all(loads);
  }

  /**
   * The Level warm-up (M21 §9.1 step 2), inside its recompile-guard exemption: bakes on the GPU
   * every species whose meshes are drawn and not baked yet (a cache miss is stored), lit by the
   * current key light. Returns the species baked.
   */
  bakePending(): number {
    if (this.#owners.list.length === 0) return 0;
    this.#owners.findMeshes(this.#scene);
    this.#checkKeyLight();
    let baked = 0;
    while (this.#bakeOne(false)) baked++;
    return baked;
  }

  /**
   * Bakes the next species in the queue, or (in play, `ask` true) asks the cache for it first;
   * false when none is left.
   */
  #bakeOne(ask: boolean): boolean {
    const next = nextImpostorToBake(this.#owners.list, this.#species, this.#createSpecies);
    if (next === null) return false;
    const { owner, species } = next;
    const light = this.#keyLight();
    const cacheKey = this.#cacheKey(species, light);
    if (ask && cacheKey !== null && species.lookup === "none") {
      void this.#load(species, cacheKey);
    } else {
      this.#bake(species, owner.meshes, owner.entity.transform.position, light, cacheKey);
    }
    return true;
  }

  readonly #createSpecies = (key: string): Species => {
    this.stats.species = this.#species.size + 1;
    return newSpecies(key);
  };

  /** The species' Generation Cache key under `light`, or null without a cache. */
  #cacheKey(species: Species, light: ImpostorLight): string | null {
    if (this.#options.store === null) return null;
    return impostorCacheKey(
      speciesLookKeyParts(this.#world, species.key, this.#settings, this.#options.backend, light),
    );
  }

  /** Asks the cache for the species' atlas; a miss bakes it on the GPU later (play or warm-up). */
  #load(species: Species, cacheKey: string): Promise<void> {
    const generation = species.generation;
    const viewSize = this.#settings.impostorViewSize;
    species.lookup = "pending";
    return this.#options.store!.load(cacheKey, viewSize).then((entry) => {
      if (species.generation !== generation || !this.#species.has(species.key)) return;
      if (entry === null) {
        species.lookup = "missed";
        return;
      }
      this.stats.atlasBytes -= speciesAtlasBytes(species);
      applyCachedAtlas(this.#three, species, entry);
      this.stats.atlasBytes += speciesAtlasBytes(species);
      this.#batches.setSpecies(species.key, {
        texture: speciesAtlasTexture(species),
        radius: species.radius,
      });
      this.#keyBaked();
    });
  }

  #bake(
    species: Species,
    meshes: readonly Any[],
    at: { x: number; y: number; z: number },
    light: ImpostorLight,
    cacheKey: string | null,
  ): void {
    const started = performance.now();
    const viewSize = this.#settings.impostorViewSize;
    this.stats.atlasBytes -= speciesAtlasBytes(species);
    const target = speciesBakeTarget(this.#three, species, viewSize);
    this.stats.atlasBytes += speciesAtlasBytes(species);
    const bounds = bakeImpostor(this.#three, this.#renderer, meshes, light, target, viewSize);
    species.baked = true;
    species.lookup = "none";
    if (bounds !== null) {
      const origin = this.#world.resource("floatingOrigin").position;
      species.offset = {
        x: bounds.centre.x - (at.x - origin.x),
        y: bounds.centre.y - (at.y - origin.y),
        z: bounds.centre.z - (at.z - origin.z),
      };
      species.radius = bounds.radius;
      this.#batches.setSpecies(species.key, { texture: target.texture, radius: bounds.radius });
      if (cacheKey !== null) {
        const entry = { viewSize, offset: species.offset, radius: bounds.radius };
        void readBackAtlas(this.#renderer, target, viewSize)
          .then((pixels) => this.#options.store?.save(cacheKey, { ...entry, pixels }))
          .catch(() => {}); // Best effort (I4): the GPU atlas stays in use.
      }
    }
    this.#keyBaked();
    this.stats.bakedMs += performance.now() - started;
  }

  /** Records the key light the current atlases were baked under. */
  #keyBaked(): void {
    this.#bakedKey.x = this.#key.x;
    this.#bakedKey.y = this.#key.y;
    this.#bakedKey.z = this.#key.z;
  }

  /** Marks every species for a re-bake when the key light turned more than 15°. */
  #checkKeyLight(): void {
    const key = this.#keyObject();
    if (key === undefined || key === null) return;
    this.#key.x = key.target.position.x - key.position.x;
    this.#key.y = key.target.position.y - key.position.y;
    this.#key.z = key.target.position.z - key.position.z;
    if (!impostorsNeedRebake(this.#bakedKey, this.#key)) return;
    for (const species of this.#species.values()) invalidateSpecies(species);
  }

  /** The lighting rig's key light (found once; found again after it left the scene). */
  #keyObject(): Any {
    if (this.#keyCache === null || this.#keyCache.parent === null) {
      this.#keyCache = this.#scene.getObjectByName?.("toyart:keyLight") ?? null;
    }
    return this.#keyCache;
  }

  /** The key light the views are lit by (a soft top light without the rig's key light). */
  #keyLight(): ImpostorLight {
    const key = this.#keyObject();
    if (key === undefined || key === null) {
      return { direction: { x: -0.4, y: -1, z: -0.3 }, color: 0xffffff, intensity: 2, ambient: 1 };
    }
    return { direction: this.#key, color: key.color, intensity: key.intensity, ambient: 1 };
  }
}
