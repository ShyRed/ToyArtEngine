/**
 * glTF model slots of render sync (REN-28, AST-13, M04 §12.1, §12.7): one slot per `transform` +
 * `model` Entity, created and removed by query hooks. Each slot holds a counted handle of its mesh
 * Asset (and of `model.texture`) and follows the handle every Frame:
 *
 * - `loading`: only the blob shadow, sized from the manifest bounds (no mesh, no placeholder flash);
 * - `ready`: the model instance (`model_instance.ts`); a new handle `version` (hot reload) rebuilds it;
 * - unknown, failed, wrong type or no mesh loader: the checker toy block (`placeholder.ts`) and
 *   **TAE7004** once per Entity and Asset ID, with the Asset ID, the Entity and its Stable ID. The
 *   block is swapped for the model when the handle becomes ready (and back when it fails).
 *
 * Since M21 (§15.2): a slot whose asset is `mesh.toy-figure` takes its handle from
 * `figures/figure_models.ts` (the Entity's generated Toy Figure) instead of the Asset registry,
 * and gets its Face Decal once the instance is built.
 *
 * New model and placeholder objects are new render objects (U3 allows them, §12.8); swapping never
 * rebuilds an existing one. Placement (the only position writes) stays in `render_sync.ts`; the
 * skinned pose is sampled by `skinning_system.ts`.
 *
 * @module
 */

import { type AssetHandle, type AssetRegistry, assetsErrors } from "@toyart/assets";
import { type EntityId, getLogger, type Unsubscribe, type World } from "@toyart/core";
import { FigureModels } from "../figures/figure_models.ts";
import type { GeometryCache } from "../geometry_cache.ts";
import type { ToyMaterials } from "../materials/toy_materials.ts";
import {
  CURRENT,
  livePoseEqualsCurrent,
  PREVIOUS,
  STATE,
  writeOffsetAndFeel,
  writePoseState,
  writeTransformState,
} from "../mesh_snapshot.ts";
import type { Hulls } from "../outline/hull_meshes.ts";
import { animatorPoseOf } from "../skinning/pose_snapshot.ts";
import type { ModelSkinning } from "../skinning/skinning_system.ts";
import { holdsTransform, refreshesTransform } from "../skinning/stepping.ts";
import type { Scene, ThreeModule } from "../three_types.ts";
import {
  missingCause,
  modelAssetState,
  modelBoundsOf,
  modelTextureOf,
} from "./model_asset_state.ts";
import {
  applyModelShadows,
  createModelInstance,
  releaseModelInstance,
  restyleModelInstance,
} from "./model_instance.ts";
import {
  copyModelStyle,
  createModelSlot,
  type ModelEntity,
  type ModelSlot,
  modelStyleChanged,
  readModelStyle,
  setModelSlotBounds,
} from "./model_slot.ts";
import {
  createPlaceholder,
  placeholderBounds,
  releasePlaceholder,
  restylePlaceholder,
} from "./placeholder.ts";

/** Model slot counts (`renderInfo().models`, M04 §12.7). */
export interface ModelCounts {
  static: number;
  skinned: number;
  placeholders: number;
  /** Slots whose handle is still loading (drawing only the blob shadow). */
  loading: number;
}

/** What model slots are built with. */
export interface ModelSyncOptions {
  readonly three: ThreeModule;
  readonly world: World;
  readonly geometries: GeometryCache;
  readonly materials: ToyMaterials;
  readonly hulls: Hulls;
  readonly skinning: ModelSkinning;
}

const log = getLogger("render");

/** Model slots of one render sync (see the module doc). */
export class ModelSync {
  /** Dense array of slots (unordered). */
  readonly slots: ModelSlot[] = [];
  readonly #options: ModelSyncOptions;
  readonly #byId = new Map<EntityId, ModelSlot>();
  readonly #unsubscribe: Unsubscribe[] = [];
  readonly #style = readModelStyle(undefined);
  readonly #context;
  /** Since M21: Toy Figure handles and Face Decals. */
  readonly figures: FigureModels;
  #assets: AssetRegistry | null | undefined = undefined;
  #nextHullId = -1;

  constructor(options: ModelSyncOptions) {
    this.#options = options;
    this.figures = new FigureModels(options.three, options.world);
    this.#context = {
      three: options.three,
      geometries: options.geometries,
      materials: options.materials,
      hulls: options.hulls,
      nextHullId: () => this.#nextHullId--,
    };
  }

  /** Subscribes to the model query (existing Entities get slots at once). Outside phases. */
  start(scene: Scene): void {
    const query = this.#options.world.query({ with: ["transform", "model"] });
    this.#unsubscribe.push(
      query.onEntityAdded((entity) => this.#add(entity, scene)),
      query.onEntityRemoved((entity) => this.#remove(entity.id)),
    );
  }

  /** The slot of an Entity, if it is drawn as a model. */
  slotOf(id: EntityId): ModelSlot | undefined {
    return this.#byId.get(id);
  }

  /** `render.snapshot` (postTick): previous ← current; current ← live Components and pose rows. */
  snapshot(): void {
    const slots = this.slots;
    for (let index = 0; index < slots.length; index++) {
      const slot = slots[index];
      const s = slot.snapshot;
      const entity = slot.entity;
      s.copyWithin(PREVIOUS, CURRENT, CURRENT + STATE);
      const pose = animatorPoseOf(entity);
      slot.stepFps = pose?.stepFps ?? 0;
      slot.holdTransform = pose?.holdTransform ?? false;
      slot.steppedAtTick = pose?.steppedAtTick ?? -1;
      if (
        refreshesTransform(slot.stepFps, slot.holdTransform, slot.steppedAtTick, slot.shownStepTick)
      ) {
        writeTransformState(s, CURRENT, entity);
        slot.shownStepTick = slot.steppedAtTick;
      }
      writeOffsetAndFeel(s, CURRENT, entity, entity.model.offset);
      this.#options.skinning.capture(slot);
    }
  }

  /**
   * `render.sync`, before placement: outside-Tick writes, the Asset state (loading, model,
   * placeholder), style changes and the skinning binding of one slot.
   */
  prepare(slot: ModelSlot, zeroTickFrame: boolean): void {
    const entity = slot.entity;
    const held = holdsTransform(slot.stepFps, slot.holdTransform);
    if (
      zeroTickFrame && !held && !livePoseEqualsCurrent(slot.snapshot, entity, entity.model.offset)
    ) {
      writePoseState(slot.snapshot, PREVIOUS, entity, entity.model.offset);
      writePoseState(slot.snapshot, CURRENT, entity, entity.model.offset);
    }
    this.#refresh(slot);
    this.#restyle(slot);
    slot.layer = entity.model.layer;
    slot.hidden = this.#options.world.has(entity, "hidden");
    this.#options.skinning.ensureBound(slot);
  }

  /** Counts slots by what they draw. */
  counts(out: ModelCounts): ModelCounts {
    out.static = 0;
    out.skinned = 0;
    out.placeholders = 0;
    out.loading = 0;
    for (const slot of this.slots) {
      if (slot.state === "loading") out.loading++;
      else if (slot.state === "placeholder") out.placeholders++;
      else if (slot.instance?.skinned === true) out.skinned++;
      else out.static++;
    }
    return out;
  }

  /** Removes every slot (releasing handles, instances and placeholders) and stops listening. */
  dispose(): void {
    for (const unsubscribe of this.#unsubscribe) unsubscribe();
    this.#unsubscribe.length = 0;
    for (const slot of [...this.slots]) this.#remove(slot.id);
    this.figures.dispose();
  }

  #add(entity: ModelEntity, scene: Scene): void {
    if (this.#byId.has(entity.id)) return;
    const slot = createModelSlot(
      this.#options.three,
      this.#options.world,
      entity,
      this.slots.length,
    );
    this.slots.push(slot);
    this.#byId.set(entity.id, slot);
    scene.add(slot.object);
    this.#refresh(slot);
  }

  #remove(id: EntityId): void {
    const slot = this.#byId.get(id);
    if (slot === undefined) return;
    this.#byId.delete(id);
    const last = this.slots.pop();
    if (last !== undefined && last !== slot) {
      this.slots[slot.index] = last;
      last.index = slot.index;
    }
    this.#dropDrawn(slot);
    this.#releaseHandles(slot);
    slot.object.removeFromParent();
  }

  /** Follows `model.asset`/`model.texture` and the handles' status (see the module doc). */
  #refresh(slot: ModelSlot): void {
    const model = slot.entity.model;
    const textureId = model.texture ?? null;
    if (model.asset !== slot.assetId || textureId !== slot.textureId) {
      this.#acquire(slot, model.asset, textureId);
    }
    const state = modelAssetState(this.#registry(), slot);
    if (state === "loading") return; // a drawn block or model stays until the new value
    if (state === "missing") {
      if (slot.state !== "placeholder") this.#showPlaceholder(slot);
      if (!slot.reportedMissing && slot.assetId !== "") this.#reportMissing(slot);
      return;
    }
    const handle = slot.handle!;
    const textureVersion = slot.textureHandle?.version ?? -1;
    if (
      slot.state !== "ready" || handle.version !== slot.handleVersion ||
      textureVersion !== slot.textureVersion
    ) this.#showModel(slot);
  }

  #acquire(slot: ModelSlot, assetId: string, textureId: string | null): void {
    this.#dropDrawn(slot);
    this.#releaseHandles(slot);
    slot.assetId = assetId;
    slot.textureId = textureId;
    slot.reportedMissing = false;
    slot.state = "loading";
    const assets = this.#registry();
    const entry = assets?.entry(assetId);
    const figure = this.figures.acquire(slot.entity, assetId);
    if (figure !== null) slot.handle = figure;
    // "" is the default of a fresh model (no mesh chosen yet): the placeholder shows, nothing loads.
    else if (assets !== null && assetId !== "" && (entry === undefined || entry.type === "mesh")) {
      slot.handle = assets.acquire(assetId);
    }
    const textureEntry = textureId === null ? undefined : assets?.entry(textureId);
    if (assets !== null && textureId !== null && textureEntry?.type === "texture") {
      slot.textureHandle = assets.acquire(textureId);
    }
    setModelSlotBounds(slot, placeholderBounds(modelBoundsOf(entry)));
  }

  #showModel(slot: ModelSlot): void {
    this.#dropDrawn(slot);
    const handle = slot.handle!;
    const asset = handle.value as Parameters<typeof createModelInstance>[1];
    const texture = modelTextureOf(slot);
    const instance = createModelInstance(this.#context, asset, slot.assetId, slot.style, texture);
    slot.instance = instance;
    slot.object.add(instance.root);
    this.figures.attach(slot.entity, instance);
    slot.state = "ready";
    slot.handleVersion = handle.version;
    slot.textureVersion = slot.textureHandle?.version ?? -1;
    if (modelBoundsOf(this.#registry()?.entry(slot.assetId)) === undefined) {
      setModelSlotBounds(slot, asset.bounds);
    }
  }

  #showPlaceholder(slot: ModelSlot): void {
    this.#dropDrawn(slot);
    slot.placeholder = createPlaceholder(this.#context, slot.bounds, slot.style);
    slot.object.add(slot.placeholder.mesh);
    slot.state = "placeholder";
    slot.handleVersion = -1;
  }

  #reportMissing(slot: ModelSlot): void {
    slot.reportedMissing = true;
    const cause = missingCause(this.#registry(), slot);
    const uid = (slot.entity as { readonly uid?: { readonly value: string } }).uid?.value ?? "";
    log.error(assetsErrors.missingAssetOnEntity({
      assetId: slot.assetId,
      entity: slot.id,
      uid,
      cause,
      candidates: this.#registry()?.manifest.similar(slot.assetId) ?? [],
    }));
  }

  /** Releases the drawn instance or placeholder (the slot keeps its handles). */
  #dropDrawn(slot: ModelSlot): void {
    this.#options.skinning.unbind(slot);
    if (slot.instance !== null) releaseModelInstance(this.#context, slot.instance);
    if (slot.placeholder !== null) releasePlaceholder(this.#context, slot.placeholder);
    slot.instance = null;
    slot.placeholder = null;
  }

  #releaseHandles(slot: ModelSlot): void {
    releaseHandle(slot.handle);
    releaseHandle(slot.textureHandle);
    slot.handle = null;
    slot.textureHandle = null;
  }

  #restyle(slot: ModelSlot): void {
    const style = readModelStyle(slot.entity, this.#style);
    if (modelStyleChanged(slot.style, style)) {
      copyModelStyle(slot.style, style);
      if (slot.instance !== null) {
        restyleModelInstance(this.#context, slot.instance, slot.style, modelTextureOf(slot));
      }
      if (slot.placeholder !== null) {
        restylePlaceholder(this.#context, slot.placeholder, slot.style);
      }
    } else {
      slot.style.blobShadow = style.blobShadow;
      slot.style.castShadow = style.castShadow;
      slot.style.receiveShadow = style.receiveShadow;
    }
    slot.role = slot.style.role;
    slot.blobShadow = slot.style.blobShadow;
    if (slot.instance !== null) applyModelShadows(slot.instance, slot.style);
  }

  /** The Game's Asset registry, looked up once (null without the assets Plugin). */
  #registry(): AssetRegistry | null {
    if (this.#assets === undefined) {
      const world = this.#options.world;
      const has = world.registry.resources().some((resource) => resource.name === "assets");
      this.#assets = has ? world.resource("assets") : null;
    }
    return this.#assets;
  }
}

function releaseHandle(handle: AssetHandle<unknown> | null): void {
  if (handle !== null && handle.status !== "released") handle.release();
}
