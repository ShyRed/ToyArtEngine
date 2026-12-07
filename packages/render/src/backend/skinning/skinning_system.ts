/**
 * The body of `render.skinning` (preRender, after `render.sync`; ANI-04, M04 §12.6) and the pose
 * half of `render.snapshot`. Per skinned model slot whose Entity has an `animator` and an
 * `animatorPose`:
 *
 * - **Bind** once the Animation Graph is compiled (the `animationGraphs` Resource, read by name:
 *   render never imports animation): the pose sampler binds the instance with the graph's procedural
 *   morph names, and the slot's {@link PoseSnapshot} maps the graph's clip names to the Asset's clip
 *   indices. A new compiled graph (hot reload) or a new instance rebinds.
 * - **Snapshot** (`render.snapshot`, every Tick): copies the pose rows and morphs.
 * - **Sample** (`render.skinning`, every Frame): rows interpolated by the Frame alpha (stepped
 *   Entities: none, `stepping.ts`), then sampled and blended into the bones and morph weights.
 *
 * Skinned models without an animator keep their bind pose. Allocation-free per Tick and Frame.
 *
 * Since M18 (§10): Animation LOD (`animation_lod.ts`) decides which bound slots are sampled this
 * Frame, and far outlines (`outline/far_outlines.ts`) hide the hulls of distant skinned Entities
 * that are not sampled every Frame. Both read their inputs from the source given to
 * {@link ModelSkinning.attach}; without one every slot is sampled every Frame and no hull hides.
 *
 * @module
 */

import type { World } from "@toyart/core";
import { type FarHull, FarOutlines } from "../../outline/far_outlines.ts";
import type { CompiledGraphView, ModelSlot } from "../models/model_slot.ts";
import type { HullTarget } from "../outline/hull_meshes.ts";
import { alwaysFullAnimation, AnimationLod, type AnimationLodSource } from "./animation_lod.ts";
import { assetClipNames, PoseSampler } from "./pose_sampler.ts";
import { animatorGraphOf, animatorPoseOf, PoseSnapshot } from "./pose_snapshot.ts";
import { FrameAlpha } from "./sample_args.ts";
import { steppedAlpha } from "./stepping.ts";

/** The `animationGraphs` Resource as render reads it. */
export interface AnimationGraphsView {
  get(id: string): CompiledGraphView | undefined;
}

/** The hull meshes far outlines show and hide (the backend's `Hulls`). */
export interface FarHullLookup {
  hullOf(target: HullTarget): FarHull | undefined;
}

/** Skinning of one backend's model slots (see the module doc). */
export class ModelSkinning {
  readonly sampler: PoseSampler;
  /** Which slots are sampled this Frame (M18 §10). */
  readonly lod = new AnimationLod();
  /** Far outlines of skinned Entities (M18 §10, PERF-12). */
  readonly farOutlines = new FarOutlines();
  readonly #world: World;
  /** The alpha each snapshot interpolates at (a holder: see `sample_args.ts`). */
  readonly #frame = new FrameAlpha();
  #graphs: AnimationGraphsView | null | undefined = undefined;
  #source: AnimationLodSource | null = null;
  #hulls: FarHullLookup | null = null;

  constructor(world: World, sampler: PoseSampler = new PoseSampler()) {
    this.#world = world;
    this.sampler = sampler;
  }

  /**
   * Sets where Animation LOD and far outlines read the settings, Quality, camera and frustum, and
   * the hulls far outlines may hide (once per backend).
   */
  attach(source: AnimationLodSource, hulls: FarHullLookup): void {
    this.#source = source;
    this.#hulls = hulls;
    this.lod.attach(source);
  }

  /** Binds, keeps or drops the slot's sampler binding (render.sync, per Frame; cheap when bound). */
  ensureBound(slot: ModelSlot): void {
    const instance = slot.instance;
    const graphId = animatorGraphOf(slot.entity);
    const pose = animatorPoseOf(slot.entity);
    if (instance === null || !instance.skinned || graphId === undefined || pose === undefined) {
      this.unbind(slot);
      return;
    }
    const graph = this.#library()?.get(graphId);
    if (graph === undefined) {
      if (slot.graph !== null && slot.graph.id !== graphId) this.unbind(slot);
      return;
    }
    if (slot.samplerSlot >= 0 && slot.graph === graph) return;
    this.unbind(slot);
    const asset = instance.asset;
    const clipNames = assetClipNames(asset);
    const clipIndexByName = new Map<string, number>();
    for (const name of graph.clipNames) {
      const index = clipNames.indexOf(name);
      if (index >= 0) clipIndexByName.set(name, index);
    }
    const durations = Float64Array.from(clipNames, (name) => asset.clips.get(name)!.duration);
    slot.samplerSlot = this.sampler.bind(instance.root, asset, graph.morphNames);
    slot.graph = graph;
    slot.poseSnapshot = new PoseSnapshot(clipIndexByName, durations, graph.morphNames);
    slot.poseSnapshot.reset(pose);
    this.lod.markPending(slot.samplerSlot); // a new binding is sampled at once
  }

  /** Drops the slot's binding (instance released, animator removed, graph changed). */
  unbind(slot: ModelSlot): void {
    if (slot.samplerSlot >= 0) this.sampler.unbind(slot.samplerSlot);
    slot.samplerSlot = -1;
    slot.graph = null;
    slot.poseSnapshot = null;
  }

  /** `render.snapshot`: the slot's pose rows and morphs of this Tick. Allocation-free. */
  capture(slot: ModelSlot): void {
    const snapshot = slot.poseSnapshot;
    if (snapshot === null) return;
    const pose = animatorPoseOf(slot.entity);
    if (pose !== undefined) snapshot.capture(pose);
  }

  /**
   * `render.skinning`: samples the bound slots Animation LOD picks at the Frame alpha and updates
   * far outlines. `full` (deterministic captures) samples every bound slot and leaves the hulls as
   * they are. Allocation-free.
   */
  sample(slots: readonly ModelSlot[], alpha: number, full = false): void {
    const lod = this.lod;
    lod.begin();
    const hulls = full ? null : this.#hulls;
    if (hulls !== null) this.farOutlines.begin(this.#source!.quality());
    for (let index = 0; index < slots.length; index++) {
      const slot = slots[index];
      const instance = slot.instance;
      if (instance === null || !instance.skinned) continue;
      const always = alwaysFullAnimation(slot);
      lod.measure(slot);
      if (hulls !== null) this.#updateFarOutlines(slot, always, hulls);
      const snapshot = slot.poseSnapshot;
      const graph = slot.graph;
      if (snapshot === null || graph === null || slot.samplerSlot < 0) continue;
      if (!lod.shouldSample(slot, always || full)) continue;
      this.#frame.alpha = steppedAlpha(slot.stepFps, alpha);
      const count = snapshot.interpolate(this.#frame);
      this.sampler.apply(
        slot.samplerSlot,
        snapshot.frameRows,
        count,
        snapshot.frameMorphs,
        graph.layerMasks,
        graph.layerAdditive,
      );
    }
  }

  /** Shows or hides the hull of every primitive of a skinned slot by its camera distance. */
  #updateFarOutlines(slot: ModelSlot, always: boolean, hulls: FarHullLookup): void {
    const far = this.farOutlines;
    far.distanceSq = this.lod.distanceSq;
    const modelVisible = slot.object.visible;
    const primitives = slot.instance!.primitives;
    for (let p = 0; p < primitives.length; p++) {
      const hull = hulls.hullOf(primitives[p].hull);
      if (hull !== undefined) far.update(hull, always, modelVisible);
    }
  }

  /** The Game's `animationGraphs` Resource, looked up once (null without the animation Plugin). */
  #library(): AnimationGraphsView | null {
    if (this.#graphs === undefined) {
      const has = this.#world.registry.resources().some((r) => r.name === "animationGraphs");
      this.#graphs = has
        ? (this.#world.resource("animationGraphs" as never) as AnimationGraphsView)
        : null;
    }
    return this.#graphs;
  }
}
