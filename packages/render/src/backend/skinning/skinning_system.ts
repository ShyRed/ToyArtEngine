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
 * @module
 */

import type { World } from "@toyart/core";
import type { CompiledGraphView, ModelSlot } from "../models/model_slot.ts";
import { assetClipNames, PoseSampler } from "./pose_sampler.ts";
import { animatorGraphOf, animatorPoseOf, PoseSnapshot } from "./pose_snapshot.ts";
import { FrameAlpha } from "./sample_args.ts";
import { steppedAlpha } from "./stepping.ts";

/** The `animationGraphs` Resource as render reads it. */
export interface AnimationGraphsView {
  get(id: string): CompiledGraphView | undefined;
}

/** Skinning of one backend's model slots (see the module doc). */
export class ModelSkinning {
  readonly sampler: PoseSampler;
  readonly #world: World;
  /** The alpha each snapshot interpolates at (a holder: see `sample_args.ts`). */
  readonly #frame = new FrameAlpha();
  #graphs: AnimationGraphsView | null | undefined = undefined;

  constructor(world: World, sampler: PoseSampler = new PoseSampler()) {
    this.#world = world;
    this.sampler = sampler;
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

  /** `render.skinning`: samples every bound slot at the Frame alpha. Allocation-free. */
  sample(slots: readonly ModelSlot[], alpha: number): void {
    for (let index = 0; index < slots.length; index++) {
      const slot = slots[index];
      const snapshot = slot.poseSnapshot;
      const graph = slot.graph;
      if (snapshot === null || graph === null || slot.samplerSlot < 0) continue;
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
