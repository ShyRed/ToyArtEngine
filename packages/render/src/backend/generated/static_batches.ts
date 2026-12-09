/**
 * Static Batches (M11 contract §11.5, PERF-06): a mesh an owner draws exactly once is merged with
 * the other single meshes of its Chunk. `static_batch_plan.ts` files the items by Chunk and
 * debounces; a due Chunk is rebuilt by `static_chunks.ts` (one merge job, colors in apply slices,
 * one draw per Chunk and Material Family).
 *
 * - Items are baked relative to their Chunk's corner (owner transform × instance in float64, the
 *   corner subtracted, then float32), so merged vertices keep sub-millimetre precision 1,000 km out. An owner that moves leaves its
 *   Chunks and is drawn by loose meshes (one per placement and part) that follow its transform
 *   every Frame; once it rests for {@link REGENERATE_DEBOUNCE_MS} it is filed again, and the loose
 *   meshes go in the step in which the Chunk rebuild that contains it lands.
 * - An owner with `hidden`, or hidden by the editor, leaves its Chunks (and its loose meshes hide).
 * - {@link StaticBatches.setOwner} reports when every Chunk the change touched has landed a rebuild
 *   that contains it, so the drawables swap the owner's instanced draws in that same step.
 * - Picking: a bounds box per owner over its single placements ({@link StaticBatches.pickCandidates}).
 * - The loose meshes and pick boxes live in `static_owner_draws.ts`.
 *
 * @module
 */

import type { EntityId, Vec3, World } from "@toyart/core";
import type { GeneratedMesh, GenerationPool } from "@toyart/procgen";
import type { GeneratedMaterialSource } from "../materials/toy_materials.ts";
import type { Mesh, Scene, ThreeModule } from "../three_types.ts";
import type { ApplyQueue } from "./apply_queue.ts";
import type { GeneratedMeshCache } from "./generated_mesh_cache.ts";
import type { GeneratedOwner, GeneratedPlacement } from "./generated_types.ts";
import { composeMatrix, multiplyMatrices } from "./instance_data.ts";
import {
  REGENERATE_DEBOUNCE_MS,
  StaticBatchPlan,
  type StaticItem,
  staticItemOf,
} from "./static_batch_plan.ts";
import { StaticChunks } from "./static_chunks.ts";
import {
  differsFromBaked,
  LooseDraws,
  PickProxies,
  writeBaked,
  writeLocalMatrix,
  writeOwnerBounds,
} from "./static_owner_draws.ts";
import { swapRemove } from "./swap_remove.ts";

interface StaticOwner {
  readonly owner: GeneratedOwner;
  placements: readonly GeneratedPlacement[];
  /** The transform the items were baked with (position, rotation, scale: 10 numbers). */
  readonly baked: Float64Array;
  /** Owner-space bounds of the placements (min xyz, max xyz), for the pick proxy. */
  readonly bounds: Float64Array;
  /** Time of the last transform change. */
  movedAt: number;
  /** True while the owner's items are in the plan. */
  filed: boolean;
  hidden: boolean;
  /** Meshes that draw the owner while it moves or until its Chunks land (null: none). */
  loose: LooseDraws | null;
  /** Cancels the wait that removes the loose meshes (null: none). */
  cancelLooseWait: (() => void) | null;
  proxy: Mesh | null;
}

/** What {@link StaticBatches} needs from the backend. */
export interface StaticBatchesContext {
  readonly three: ThreeModule;
  readonly world: World;
  readonly scene: Scene;
  readonly materials: GeneratedMaterialSource;
  readonly cache: GeneratedMeshCache;
  readonly queue: ApplyQueue;
  readonly pool: () => GenerationPool;
  readonly now: () => number;
}

/** The Static Batches of one backend (see the module doc). */
export class StaticBatches {
  readonly #context: StaticBatchesContext;
  readonly #plan = new StaticBatchPlan<GeneratedMesh>();
  readonly #chunks: StaticChunks;
  readonly #owners = new Map<EntityId, StaticOwner>();
  /** The values of `#owners`, walked every Frame. */
  readonly #ownerList: StaticOwner[] = [];
  readonly #proxies: PickProxies;
  #editorHidden: ReadonlySet<EntityId> = new Set();
  #nextLoose = 0;
  readonly #origin = { x: 0, y: 0, z: 0 };
  readonly #ownerMatrix = new Float64Array(16);
  readonly #localMatrix = new Float64Array(16);
  /** Owner × placement in float64 (the Chunk corner is subtracted before float32). */
  readonly #worldMatrix = new Float64Array(16);

  constructor(context: StaticBatchesContext) {
    this.#context = context;
    this.#chunks = new StaticChunks(context);
    this.#proxies = new PickProxies(context.three);
  }

  /** Merge jobs in flight. */
  get pending(): number {
    return this.#chunks.pending;
  }

  /** True while a Chunk waits for its rebuild, a merge job runs or a change waits to land. */
  get busy(): boolean {
    return this.#chunks.pending > 0 || this.#plan.dirty || this.#chunks.waiting;
  }

  /** Static draws (one per Chunk and Material Family). */
  get draws(): number {
    return this.#chunks.draws;
  }

  /** Loose meshes drawn (owners that move or wait for their Chunks). */
  get looseDraws(): number {
    let draws = 0;
    for (const state of this.#ownerList) draws += state.loose?.size ?? 0;
    return draws;
  }

  /** The Entities the editor hides (a live set, read every Frame). */
  setEditorHidden(hidden: ReadonlySet<EntityId>): void {
    this.#editorHidden = hidden;
  }

  /**
   * Replaces an owner's single-instance placements (empty: removes them). `landed` runs once the
   * change is drawn: at once when no Chunk is involved, else in the apply step in which the last
   * touched Chunk's rebuild lands. Returns a function that cancels the callback.
   */
  setOwner(
    owner: GeneratedOwner,
    placements: readonly GeneratedPlacement[],
    landed: () => void = () => {},
  ): () => void {
    let state = this.#owners.get(owner.id);
    if (state === undefined && placements.length === 0) {
      landed();
      return () => {};
    }
    if (state === undefined) {
      state = {
        owner,
        placements,
        baked: new Float64Array(10),
        bounds: new Float64Array(6),
        movedAt: -Infinity,
        filed: false,
        hidden: this.#isHidden(owner),
        loose: null,
        cancelLooseWait: null,
        proxy: null,
      };
      this.#owners.set(owner.id, state);
      this.#ownerList.push(state);
      writeBaked(owner.transform, state.baked);
    }
    state.placements = placements;
    writeOwnerBounds(placements, state.bounds);
    if (state.loose !== null) {
      // Drawn loose (moving, or resting until its Chunks land): the new content shows at once.
      this.#dropLoose(state);
      if (placements.length === 0) {
        this.#fileOrClear(state, true);
        this.#forget(state);
      } else {
        this.#createLoose(state);
        if (state.filed) this.#dropLooseOnLanding(state, this.#fileOrClear(state));
      }
      landed();
      return () => {};
    }
    const touched = this.#fileOrClear(state);
    if (placements.length === 0) this.#forget(state);
    return this.#chunks.whenLanded(touched, landed);
  }

  /** Removes an owner's items (its Chunks rebuild) and its loose meshes. */
  removeOwner(owner: EntityId): void {
    const state = this.#owners.get(owner);
    if (state === undefined) return;
    this.#dropLoose(state);
    this.#forget(state);
    this.#plan.removeOwner(owner, this.#context.now());
  }

  /**
   * Each Frame: hide and move owners (moving ones leave their Chunks and draw loose, resting ones
   * are filed again), rebuild due Chunks, place draws at the Floating Origin. `generationSettled`
   * (no job in flight, nothing left to apply) makes every dirty Chunk due without its debounce.
   */
  sync(origin: Readonly<Vec3>, generationSettled = false): void {
    this.#origin.x = origin.x;
    this.#origin.y = origin.y;
    this.#origin.z = origin.z;
    const now = this.#context.now();
    const owners = this.#ownerList;
    for (let index = 0; index < owners.length; index++) this.#syncOwner(owners[index], now);
    const due = this.#plan.takeDue(now, generationSettled);
    for (let index = 0; index < due.length; index++) {
      this.#chunks.rebuild(due[index], this.#plan.itemsOf(due[index]));
    }
    this.#chunks.place(origin);
  }

  /** One pick proxy per owner: a box over its single placements, placed at the owner. */
  *pickCandidates(): IterableIterator<{ readonly id: EntityId; readonly object: Mesh }> {
    for (const state of this.#ownerList) {
      if (state.hidden) continue;
      const proxy = state.proxy ??= this.#proxies.create();
      this.#proxies.place(proxy, state.owner.transform, state.bounds, this.#origin);
      yield { id: state.owner.id, object: proxy };
    }
  }

  /** Removes every draw. */
  dispose(): void {
    for (const state of this.#ownerList) this.#dropLoose(state);
    this.#owners.clear();
    this.#ownerList.length = 0;
    this.#chunks.dispose();
    this.#proxies.dispose();
  }

  #isHidden(owner: GeneratedOwner): boolean {
    return this.#context.world.has(owner, "hidden") || this.#editorHidden.has(owner.id);
  }

  #syncOwner(state: StaticOwner, now: number): void {
    const hidden = this.#isHidden(state.owner);
    if (hidden !== state.hidden) {
      state.hidden = hidden;
      // Hidden: out of the Chunks. Shown again: back in, unless it is drawn loose (moving).
      if (hidden ? state.filed : state.loose === null) this.#fileOrClear(state);
    }
    if (differsFromBaked(state.owner.transform, state.baked)) {
      writeBaked(state.owner.transform, state.baked);
      state.movedAt = now;
      if (state.loose === null) this.#createLoose(state);
      state.cancelLooseWait?.();
      state.cancelLooseWait = null;
      if (state.filed) this.#fileOrClear(state, true);
    } else if (
      state.loose !== null && !state.filed && state.cancelLooseWait === null && !state.hidden &&
      now - state.movedAt >= REGENERATE_DEBOUNCE_MS
    ) {
      // At rest: back into the Chunks; the loose meshes stay until those rebuilds land.
      this.#dropLooseOnLanding(state, this.#fileOrClear(state));
    }
    state.loose?.place(state.owner.transform, this.#origin, state.hidden);
  }

  /**
   * Files the owner's items in the plan, or removes them (`clear`, or hidden, or no placements).
   * Returns the Chunks touched.
   */
  #fileOrClear(state: StaticOwner, clear = false): Set<string> {
    const now = this.#context.now();
    if (clear || state.hidden || state.placements.length === 0) {
      state.filed = false;
      return this.#plan.removeOwner(state.owner.id, now);
    }
    state.filed = true;
    return this.#plan.setOwnerItems(state.owner.id, this.#items(state), now);
  }

  #items(state: StaticOwner): StaticItem<GeneratedMesh>[] {
    const { position, rotation, scale } = state.owner.transform;
    composeMatrix(position, rotation, scale, this.#ownerMatrix);
    const items: StaticItem<GeneratedMesh>[] = [];
    for (const placement of state.placements) {
      writeLocalMatrix(placement, this.#localMatrix);
      multiplyMatrices(this.#ownerMatrix, 0, this.#localMatrix, 0, this.#worldMatrix, 0);
      items.push(staticItemOf(placement.mesh, this.#worldMatrix));
    }
    return items;
  }

  /** Removes the owner's loose meshes once every touched Chunk has landed its rebuild. */
  #dropLooseOnLanding(state: StaticOwner, touched: Set<string>): void {
    state.cancelLooseWait?.();
    let landedAtOnce = false;
    const cancel = this.#chunks.whenLanded(touched, () => {
      landedAtOnce = true;
      state.cancelLooseWait = null;
      this.#dropLoose(state);
    });
    if (!landedAtOnce) state.cancelLooseWait = cancel;
  }

  #forget(state: StaticOwner): void {
    state.cancelLooseWait?.();
    state.cancelLooseWait = null;
    this.#owners.delete(state.owner.id);
    swapRemove(this.#ownerList, state);
  }

  #createLoose(state: StaticOwner): void {
    state.loose = new LooseDraws(
      this.#context,
      state.owner.id,
      state.placements,
      () => `loose:${++this.#nextLoose}`,
    );
    state.loose.place(state.owner.transform, this.#origin, state.hidden);
  }

  #dropLoose(state: StaticOwner): void {
    state.loose?.dispose();
    state.loose = null;
  }
}
