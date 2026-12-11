/**
 * The Impostors of one backend (REN-39; M21 contract §13): bakes each species once its meshes are
 * drawn (one species per Frame), re-bakes every species when the key light has turned more than
 * 15° in the Mood's frame (`impostor_key_light.ts`), and each Frame moves the instances beyond
 * `impostorDistanceM × drawDistanceScale` from their meshes to their species' card batch, both
 * drawing over the `IMPOSTOR_FADE_M` band (`impostorFade`) with complementary dither: the cards
 * through their material, the meshes through the `generatedInstanced` fade mask, fed per owner
 * instance by the Owner Batches' `ownerState` (M23 §4.4, ADR 0142): each Frame writes
 * `setOwnerState(owner, fade, fade >= 1 || hidden)` for every owner, then one `flush()`. It never
 * touches an owner mesh's `visible` or `userData`, and never walks the scene: the Owner Batches
 * index the owners and give the baker a species' meshes (`speciesMeshes`). An Entity with
 * `hidden`, or hidden by the editor, draws no card and no mesh.
 *
 * A bake asks the Generation Cache (`impostor` namespace, `impostor_cache.ts`) first; on a miss
 * the GPU bake's pixels are read back and stored, so the next load uploads them instead. The
 * Level warm-up asks the cache for every drawn species at once (`loadCached`), then bakes the
 * misses on the GPU (`bakePending`, M21 §9.1 step 2) inside its recompile-guard exemption. Both
 * first drop the species no Entity draws any more (the previous Level's), with their atlases and
 * batches.
 *
 * - Implementation note (N): an instance is an Entity with an Impostor Recipe (its drawn meshes
 *   swap as one).
 *
 * @module
 */

import type { EntityId, World } from "@toyart/core";
import { IMPOSTOR_WARM_UP_FADE, impostorStartM } from "../../impostors/impostor_fade.ts";
import { IMPOSTOR_FADE_M, type ImpostorStats } from "../../impostors/impostor_types.ts";
import type { QualitySettings } from "../../quality.ts";
import type { Any } from "../grass/grass_material.ts";
import { hasImpostorToBake, nextImpostorToBake } from "./impostor_bake_queue.ts";
import { ImpostorBaker, type ImpostorLight } from "./impostor_baker.ts";
import { ImpostorBatches, ImpostorCard } from "./impostor_batches.ts";
import { type ImpostorAtlasStore, impostorCacheKey } from "./impostor_cache.ts";
import { ImpostorKeyLight } from "./impostor_key_light.ts";
import { type ImpostorOwner, ImpostorOwners } from "./impostor_owners.ts";
import type { OwnerBatches } from "./owner_batches.ts";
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

/** Drain rounds of {@link ImpostorRenderer.whenIdle} (a key light turn re-asks every species). */
const MAX_IDLE_ROUNDS = 8;

type MutableImpostorStats = { -readonly [K in keyof ImpostorStats]: ImpostorStats[K] };

/** What the renderer needs besides three, the renderer, the scene and the World. */
export interface ImpostorRendererOptions {
  readonly settings: QualitySettings;
  readonly backend: "webgpu" | "webgl2";
  /** The Generation Cache's `impostor` namespace; null bakes every species on the GPU. */
  readonly store: ImpostorAtlasStore | null;
  /** True when the editor hides the Entity (its generated content is not drawn); default never. */
  readonly editorHidden?: (entity: EntityId) => boolean;
  /** The Owner Batches that draw the owners' meshes (M23 §4; generated content's). */
  readonly owners: OwnerBatches;
}

/** The Impostors of one backend (see the module doc). */
export class ImpostorRenderer {
  readonly stats: MutableImpostorStats = { species: 0, instances: 0, atlasBytes: 0, bakedMs: 0 };
  readonly #three: Any;
  readonly #renderer: Any;
  readonly #world: World;
  readonly #owners: ImpostorOwners;
  readonly #ownerBatches: OwnerBatches;
  readonly #batches: ImpostorBatches;
  readonly #baker: ImpostorBaker;
  readonly #keyLight: ImpostorKeyLight;
  readonly #species = new Map<string, Species>();
  readonly #used = new Set<string>();
  /** Generation Cache lookups on their way (awaited by {@link settle}). */
  readonly #loads = new Set<Promise<void>>();
  /** Atlas readbacks and Generation Cache saves on their way (M24 §3.4). */
  readonly #saves = new Set<Promise<void>>();
  /** Lookups, bakes and saves finished (M24 §3.4). */
  #completed = 0;
  readonly #options: ImpostorRendererOptions;
  #settings: QualitySettings;
  /**
   * True during the Level warm-up's hidden Frames: every ready instance draws card and mesh
   * ({@link impostorFrameFade}), so the card pipeline compiles in the warm-up.
   */
  warmUp = false;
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
    this.#world = world;
    this.#options = options;
    this.#settings = options.settings;
    this.#ownerBatches = options.owners;
    this.#owners = new ImpostorOwners(world, (entity) => options.owners.has(entity));
    this.#batches = new ImpostorBatches(three, scene, options.backend === "webgpu");
    this.#baker = new ImpostorBaker(three, renderer);
    this.#keyLight = new ImpostorKeyLight(scene);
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
    this.#owners.refreshSpecies();
    this.#checkKeyLight();
    this.#bakeOne(true);
    const origin = this.#world.resource("floatingOrigin").position;
    const start = impostorStartM(this.#settings);
    // Read once, before the loop: a module constant or field load merged into the per-owner fade
    // makes V8 keep the fade as a boxed value (M21 I7).
    const warmUpFade = this.warmUp ? IMPOSTOR_WARM_UP_FADE * 1 : -1;
    const ownerBatches = this.#ownerBatches;
    for (let i = 0; i < owners.length; i++) {
      const owner = owners[i];
      const species = this.#species.get(owner.species);
      const ready = species !== undefined && speciesAtlasTexture(species) !== null;
      const hidden = this.#hidden(owner);
      let fade = 0;
      if (ready && !hidden) {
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
      // `impostorDraw(fade) === ImpostorDraw.card` (written out for the same reason) hides the
      // owner's instances: no mesh pixel and no shadow (M23 §4.4).
      ownerBatches.setOwnerState(owner.entity.id, fade, fade >= 1 || hidden);
    }
    ownerBatches.flush();
    this.#batches.end();
    this.stats.instances = this.#batches.instances;
  }

  dispose(): void {
    this.#owners.dispose();
    this.#batches.dispose();
    this.#baker.dispose();
    for (const species of this.#species.values()) disposeSpecies(species);
    this.#species.clear();
    this.stats.species = 0;
    this.stats.atlasBytes = 0;
  }

  /**
   * The Level warm-up, before compiling (M21 §9.1 step 1): drops the species no Entity draws and
   * asks the Generation Cache for every species whose owners are drawn; resolves once all
   * answered, so {@link bakePending} bakes only the misses.
   */
  async loadCached(): Promise<void> {
    this.#dropUnusedSpecies();
    if (this.#options.store === null || this.#owners.list.length === 0) return;
    this.#owners.refreshSpecies();
    this.#checkKeyLight();
    const loads: Promise<void>[] = [];
    for (const owner of this.#owners.list) {
      let species = this.#species.get(owner.species);
      if (species === undefined) species = this.#createSpecies(owner.species);
      if (species.baked || species.lookup !== "none" || !owner.drawn) continue;
      loads.push(this.#load(species, this.#cacheKey(species, this.#keyLight.light())!));
    }
    await Promise.all(loads);
  }

  /**
   * The Level warm-up (M21 §9.1 step 2), inside its recompile-guard exemption: bakes on the GPU
   * every species whose meshes are drawn and not baked yet (a cache miss is stored), lit by the
   * current key light. Returns the species baked.
   */
  bakePending(): number {
    this.#dropUnusedSpecies();
    if (this.#owners.list.length === 0) return 0;
    this.#owners.refreshSpecies();
    this.#checkKeyLight();
    let baked = 0;
    while (this.#bakeOne(false)) baked++;
    return baked;
  }

  /**
   * A deterministic capture's settle step (M21 §16): every species whose meshes are drawn gets its
   * atlas for the current key light now: the cache lookups play started and those for the
   * remaining species are awaited, then the misses bake on the GPU ({@link bakePending}). So no
   * atlas lands, one species per Frame, between two captures. Run inside the capture's
   * recompile-guard exemption.
   */
  async settle(): Promise<void> {
    await this.loadCached();
    while (this.#loads.size > 0) await Promise.allSettled(this.#loads);
    this.bakePending();
  }

  /**
   * The `impostor-bakes` Work Queue's `whenIdle()` (M24 §3.4): drains through {@link settle}, then
   * waits for the atlas readbacks and cache saves it started, until {@link pending} is 0.
   */
  async whenIdle(): Promise<void> {
    for (let round = 0; round < MAX_IDLE_ROUNDS; round++) {
      await this.settle();
      while (this.#saves.size > 0) await Promise.allSettled(this.#saves);
      if (this.pending === 0) return;
    }
  }

  /**
   * The `impostor-bakes` Work Queue's `pending()` (M24 §3.4): Generation Cache lookups and atlas
   * readbacks in flight, plus 1 while a species with a drawn owner is not baked (its lookup
   * missed, or it was not asked yet). A species no drawn owner uses cannot bake and is not
   * counted. Allocation-free.
   */
  get pending(): number {
    const waiting = hasImpostorToBake(this.#owners.list, this.#species) ? 1 : 0;
    return this.#loads.size + this.#saves.size + waiting;
  }

  /** Cache answers, GPU bakes and atlas saves finished since creation (M24 §3.4). */
  get completed(): number {
    return this.#completed;
  }

  /** True when the owner's Entity is hidden (`hidden`, or by the editor): it draws no card. */
  #hidden(owner: ImpostorOwner): boolean {
    return this.#world.has(owner.entity, "hidden") ||
      this.#options.editorHidden?.(owner.entity.id) === true;
  }

  /**
   * Bakes the next species in the queue, or (in play, `ask` true) asks the cache for it first;
   * false when none is left.
   */
  #bakeOne(ask: boolean): boolean {
    const next = nextImpostorToBake(this.#owners.list, this.#species, this.#newSpecies);
    if (next === null) return false;
    const { species } = next;
    const light = this.#keyLight.light();
    const cacheKey = this.#cacheKey(species, light);
    if (ask && cacheKey !== null && species.lookup === "none") {
      void this.#load(species, cacheKey);
    } else {
      // The species' meshes from the Owner Batches: one owner's, at the render-space origin
      // (M23 §4.2), so the card offset is measured from the owner's pivot.
      const meshes = this.#ownerBatches.speciesMeshes(species.key);
      const pivot = this.#world.resource("floatingOrigin").position;
      this.#bake(species, meshes, pivot, light, cacheKey);
    }
    return true;
  }

  /** A new species, counted in the stats (the bake queue adds it to the map). */
  readonly #newSpecies = (key: string): Species => {
    this.stats.species = this.#species.size + 1;
    return newSpecies(key);
  };

  #createSpecies(key: string): Species {
    const species = this.#newSpecies(key);
    this.#species.set(key, species);
    return species;
  }

  /** Frees the atlases and batches of species no owner draws any more (a Level change). */
  #dropUnusedSpecies(): void {
    const used = this.#owners.usedSpecies(this.#used);
    for (const [key, species] of this.#species) {
      if (used.has(key)) continue;
      this.stats.atlasBytes -= speciesAtlasBytes(species);
      disposeSpecies(species);
      species.generation++; // a cache answer still on its way is dropped
      this.#species.delete(key);
      this.#batches.removeSpecies(key);
    }
    this.stats.species = this.#species.size;
  }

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
    const load = this.#options.store!.load(cacheKey, viewSize).then((entry) => {
      if (species.generation !== generation || this.#species.get(species.key) !== species) return;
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
    });
    this.#loads.add(load);
    const done = () => {
      this.#loads.delete(load);
      this.#completed++;
    };
    void load.then(done, done);
    return load;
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
    const bounds = this.#baker.bake(meshes, light, target, viewSize);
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
        const save: Promise<void> = readBackAtlas(this.#renderer, target, viewSize)
          .then((pixels) => this.#options.store?.save(cacheKey, { ...entry, pixels }))
          .catch(() => {}) // Best effort (I4): the GPU atlas stays in use.
          .finally(() => {
            this.#saves.delete(save);
            this.#completed++;
          });
        this.#saves.add(save);
      }
    }
    this.#completed++;
    this.stats.bakedMs += performance.now() - started;
  }

  /** Marks every species for a re-bake when the key light turned in the Mood's frame. */
  #checkKeyLight(): void {
    if (!this.#keyLight.update()) return;
    for (const species of this.#species.values()) invalidateSpecies(species);
  }
}
