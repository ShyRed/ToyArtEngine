/**
 * Binding an animator Entity to its compiled graph (M04 §13.1, §13.4): the per-Entity working
 * state `animation.animator` keeps next to `animatorPose` — the param and morph arrays behind the
 * pose's live record views, the per-layer "completed a cycle" flags and the blink seed.
 *
 * A binding is made when the graph is first available (the pose then gets one `params` key per
 * graph param and one `morphs` key per procedural morph) and again when the graph changes (hot
 * reload: the animator restarts, `resetAnimator`). Binding keeps the pose's existing values unless
 * it resets, so spawning a World dump continues where it was.
 *
 * @module
 */

import type { ComponentTypes, Entity, World } from "@toyart/core";
import { blinkSeed } from "./blink.ts";
import { type CompiledAnimationGraph, MAX_LAYERS } from "./compiled_graph.ts";
import { createRecordView, type LayerStateData, presizePose } from "./pose_values.ts";
import { clearLayer, enterLayer } from "./state_machine.ts";

/** One animator Entity's working state. */
export class AnimatorBinding {
  /** Live param values (the pose's `params` view reads and writes them). */
  readonly params: Float64Array;
  /** Graph defaults per param (absent source Components fall back to them). */
  readonly defaults: Float64Array;
  /** Procedural morph weights (the pose's `morphs` view reads them). */
  readonly morphs: Float64Array;
  readonly paramsView: Record<string, number>;
  readonly morphsView: Record<string, number>;
  /** 1 once the current looping state of a layer completed a cycle. */
  readonly cycled = new Uint8Array(MAX_LAYERS);
  /** The pose lists this binding shaped (re-bound when replaced from outside). */
  readonly layersList: readonly unknown[];
  readonly posesList: readonly unknown[];

  constructor(
    readonly graph: CompiledAnimationGraph,
    pose: ComponentTypes["animatorPose"],
    readonly seed: number,
  ) {
    const count = graph.params.length;
    this.params = new Float64Array(count);
    this.defaults = Float64Array.from(graph.params, (param) => param.defaultValue);
    this.morphs = new Float64Array(graph.morphNames.length);
    this.paramsView = createRecordView(graph.paramNames, this.params);
    this.morphsView = createRecordView(graph.morphNames, this.morphs);
    this.layersList = pose.layers;
    this.posesList = pose.poses;
  }

  /** True while the pose still holds this binding's views and lists. */
  matches(pose: ComponentTypes["animatorPose"]): boolean {
    return pose.params === this.paramsView && pose.morphs === this.morphsView &&
      pose.layers === this.layersList && pose.poses === this.posesList;
  }
}

/** A number from a record value (booleans 0/1), or undefined. */
function numberOf(record: Readonly<Record<string, unknown>>, key: string): number | undefined {
  if (!Object.hasOwn(record, key)) return undefined;
  const value = record[key];
  if (typeof value === "boolean") return value ? 1 : 0;
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/**
 * Bind `entity` (with `animator` and `animatorPose`) to `graph`. `reset` starts over: entry
 * states, phases 0, no fades, params from `animator.params` (else the graph defaults), no blink
 * scheduled. Without `reset`, values already in the pose are kept. Setup-time (allocates).
 */
export function bindAnimator(
  world: World,
  entity: Entity,
  graph: CompiledAnimationGraph,
  reset: boolean,
): AnimatorBinding {
  const pose = entity.animatorPose!;
  const animator = entity.animator!;
  presizePose(pose);
  const previousParams = pose.params as Readonly<Record<string, unknown>>;
  const previousMorphs = pose.morphs as Readonly<Record<string, unknown>>;
  const binding = new AnimatorBinding(
    graph,
    pose,
    blinkSeed(world.seed, entity.uid?.value ?? null, entity.id),
  );
  graph.params.forEach((param, i) => {
    binding.params[i] = (reset ? undefined : numberOf(previousParams, param.name)) ??
      numberOf(animator.params, param.name) ?? param.defaultValue;
  });
  graph.morphNames.forEach((name, i) => {
    binding.morphs[i] = (reset ? undefined : numberOf(previousMorphs, name)) ?? 0;
  });
  pose.params = binding.paramsView;
  pose.morphs = binding.morphsView;
  const layers = pose.layers as LayerStateData[];
  for (let i = 0; i < MAX_LAYERS; i++) {
    const layer = graph.layers[i];
    if (layer === undefined) clearLayer(layers[i]);
    else if (reset || !layer.stateIndex.has(layers[i].state)) enterLayer(layer, layers[i]);
    else if (layers[i].previous !== "" && !layer.stateIndex.has(layers[i].previous)) {
      layers[i].previous = "";
      layers[i].fadeTicks = 0;
      layers[i].fadeElapsed = 0;
    }
  }
  if (reset) {
    for (const row of pose.poses) row.weight = 0;
    pose.blinkStartTick = -1;
    pose.blinkEndTick = -1;
  }
  return binding;
}
