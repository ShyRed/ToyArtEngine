/**
 * System `animation.animator` (ANI-04/05/06/08/13, M04 §13.3): postTick, after `animation.tweens`,
 * before `animation.feel`, label `animation`.
 *
 * Per Entity with `animator` and `animatorPose`, in ascending EntityId, with a compiled graph:
 * 1. params from their source Components (absent Component → the graph default);
 * 2–4. each layer's transitions, phase clocks (blend weights, `nativeSpeed` rates, phase sync) and
 *    crossfade (`state_machine.ts`);
 * 5. pose rows into the pre-sized `animatorPose.poses` (unused rows get weight 0);
 * 6. `animationEvent`s from each layer's dominant clip (unstepped clock);
 * 7. the procedural blink;
 * 8. stop-motion: with a step rate, rows and morphs change only on step Ticks (`steppedAtTick`).
 * An Entity whose graph failed is skipped with weight-0 rows and logs TAE5006 once. Reads Component
 * data, the Style Vector and Tick time only; writes only `animatorPose` and `animationEvent`
 * (D11). Allocation-free in steady state except for emitted events (D14).
 *
 * @module
 */

import {
  defineSystem,
  type Entity,
  type Logger,
  type SystemEvents,
  type World,
} from "@toyart/core";
import { styleChannel } from "@toyart/style";
import { animationErrors } from "../animation_errors.ts";
import { type AnimatorBinding, bindAnimator } from "./animator_binding.ts";
import { type AnimatorRuntime, animatorRuntimeOf } from "./animator_runtime.ts";
import { BlinkState, stepBlink } from "./blink.ts";
import { findCrossedEvents } from "./clip_events.ts";
import {
  type CompiledAnimationGraph,
  type CompiledState,
  MAX_POSE_ROWS,
} from "./compiled_graph.ts";
import { readParamSource } from "./param_sources.ts";
import type { LayerStateData, PoseRowData } from "./pose_values.ts";
import { LayerStep, stepLayer } from "./state_machine.ts";
import { isStepTick, resolveStepFps } from "./stepping.ts";
import "./animation_event.ts";
import "./animator_component.ts";
import "./animator_pose_component.ts";

/** Offset of the Style Vector channel `animation.steppingFps`. */
const STEPPING_FPS_CHANNEL = styleChannel("animation.steppingFps");

/** Per-Tick values shared by every Entity of one run (numbers travel in fields, not arguments). */
class AnimatorTick {
  tick = 0;
  tickRate = 60;
  styleFps = 0;
  rowCount = 0;
  writeRows = true;
  /** Phase and weight factor of the rows being written. */
  rowPhase = 0;
  rowScale = 1;
}

const tickState = new AnimatorTick();
const step = new LayerStep();
const blink = new BlinkState();

/** System `animation.animator`. */
export const animatorSystem = defineSystem({
  phase: "postTick",
  doc:
    "Advances every animator's Animation Graph by one Tick (params, transitions, blends, events, blink, stepping) into animatorPose.",
  labels: ["animation"],
  after: ["animation.tweens"],
  before: ["animation.feel"],
  queries: { animated: { with: ["animator", "animatorPose"] } },
  run(world, ctx) {
    if (ctx.queries.animated.entities.length === 0) return;
    const runtime = animatorRuntimeOf(world);
    const dt = ctx.time.fixedDelta;
    tickState.tick = ctx.time.tick;
    tickState.tickRate = Math.round(1 / dt);
    const style = runtime.style;
    tickState.styleFps = style === null ? 0 : style.vector[STEPPING_FPS_CHANNEL];
    step.dt = dt;
    step.tickRate = tickState.tickRate;
    blink.tickRate = tickState.tickRate;
    const order = runtime.order;
    for (let i = 0; i < order.length; i++) {
      evaluateEntity(world, runtime, order[i], ctx.events, ctx.log);
    }
  },
});

/** Advance one animator Entity by one Tick. */
function evaluateEntity(
  world: World,
  runtime: AnimatorRuntime,
  entity: Entity,
  events: SystemEvents<never>,
  log: Logger,
): void {
  const animator = entity.animator!;
  const pose = entity.animatorPose!;
  const graph = runtime.library.compiled(animator.graph);
  if (graph === undefined) {
    skipEntity(runtime, entity, log);
    return;
  }
  let binding = runtime.bindings.get(entity.id);
  if (binding === undefined || binding.graph !== graph || !binding.matches(pose)) {
    const reset = binding !== undefined && binding.graph !== graph;
    binding = bindAnimator(world, entity, graph, reset);
    runtime.bindings.set(entity.id, binding);
  }

  // 1. Params.
  const params = graph.params;
  for (let i = 0; i < params.length; i++) {
    const source = params[i].source;
    if (source !== null) readParamSource(source, entity, binding.params, binding.defaults, i);
  }

  // 8 (rate first: it decides whether rows are written this Tick).
  const stepFps = resolveStepFps(animator.steppingFps, tickState.styleFps);
  if (pose.stepFps !== stepFps) pose.stepFps = stepFps;
  if (pose.holdTransform !== animator.holdTransform) pose.holdTransform = animator.holdTransform;
  const tick = tickState.tick;
  tickState.writeRows = stepFps === 0 || isStepTick(tick, stepFps, tickState.tickRate);
  if (stepFps > 0 && tickState.writeRows) pose.steppedAtTick = tick;

  // 2–6. Layers, rows and events.
  step.speed = animator.speed;
  tickState.rowCount = 0;
  const layers = pose.layers as LayerStateData[];
  const rows = pose.poses as PoseRowData[];
  for (let layer = 0; layer < graph.layers.length; layer++) {
    const value = layers[layer];
    stepLayer(graph.layers[layer], value, binding.params, step, binding.cycled, layer);
    if (tickState.writeRows) writeLayerRows(graph, value, rows, layer);
    emitLayerEvents(graph, entity, layer, events);
  }
  if (tickState.writeRows) {
    for (let r = tickState.rowCount; r < MAX_POSE_ROWS; r++) {
      if (rows[r].weight !== 0) rows[r].weight = 0;
    }
  }

  // 7. Blink.
  if (graph.blink !== null) evaluateBlink(graph, binding, pose);
}

/** The graph is unavailable: rows keep weight 0; a failed graph logs TAE5006 once per Entity. */
function skipEntity(runtime: AnimatorRuntime, entity: Entity, log: Logger): void {
  const rows = entity.animatorPose!.poses;
  for (let r = 0; r < rows.length; r++) if (rows[r].weight !== 0) rows[r].weight = 0;
  runtime.bindings.delete(entity.id);
  const graphId = entity.animator!.graph;
  if (runtime.library.status(graphId) !== "failed") return;
  if (runtime.reportedMissingGraph.has(entity.id)) return;
  runtime.reportedMissingGraph.add(entity.id);
  log.error(animationErrors.animationGraphUnavailable({
    entity: entity.id,
    uid: entity.uid?.value ?? "",
    graph: graphId,
    cause: runtime.library.failureCause(graphId),
  }));
}

/** Rows of the layer's current state (× fade) and fading-out state (× 1 − fade), × layer weight. */
function writeLayerRows(
  graph: CompiledAnimationGraph,
  value: LayerStateData,
  rows: PoseRowData[],
  layer: number,
): void {
  tickState.rowPhase = value.phase;
  tickState.rowScale = step.fade * step.layerWeight;
  writeStateRows(graph, step.current!, step.currentWeights, rows, layer);
  const previous = step.previous;
  if (previous !== null) {
    tickState.rowPhase = value.previousPhase;
    tickState.rowScale = (1 - step.fade) * step.layerWeight;
    writeStateRows(graph, previous, step.previousWeights, rows, layer);
  }
}

/**
 * One row per point of `state`: time = rowPhase · duration, weight = wᵢ · rowScale (fade or
 * 1 − fade, times the layer weight; both in `tickState`). Rows beyond MAX_POSE_ROWS cannot occur (the
 * compiler checks the row budget).
 */
function writeStateRows(
  graph: CompiledAnimationGraph,
  state: CompiledState,
  weights: Float64Array,
  rows: PoseRowData[],
  layer: number,
): void {
  const phase = tickState.rowPhase;
  const scale = tickState.rowScale;
  const clips = state.clips;
  for (let p = 0; p < clips.length && tickState.rowCount < MAX_POSE_ROWS; p++) {
    const row = rows[tickState.rowCount++];
    const clip = graph.clipNames[clips[p]];
    if (row.clip !== clip) row.clip = clip;
    row.time = phase * state.durations[p];
    row.weight = weights[p] * scale;
    if (row.layer !== layer) row.layer = layer;
  }
}

/** `animationEvent`s of the layer's dominant clip whose time the clock crossed this Tick. */
function emitLayerEvents(
  graph: CompiledAnimationGraph,
  entity: Entity,
  layer: number,
  events: SystemEvents<never>,
): void {
  const current = step.current!;
  const clip = current.clips[step.dominantPoint];
  const clipEvents = graph.events[clip];
  if (clipEvents === null) return;
  const window = step.events;
  findCrossedEvents(clipEvents, window);
  for (let i = 0; i < window.count; i++) {
    events.emit("animationEvent", {
      entity: entity.id,
      name: clipEvents.names[window.indices[i]],
      clip: graph.clipNames[clip],
      layer,
    });
  }
}

/** Schedule the blink from the pose's Ticks and write the morph weight (on step Ticks only). */
function evaluateBlink(
  graph: CompiledAnimationGraph,
  binding: AnimatorBinding,
  pose: NonNullable<Entity["animatorPose"]>,
): void {
  const settings = graph.blink!;
  blink.seed = binding.seed;
  blink.startTick = pose.blinkStartTick;
  blink.endTick = pose.blinkEndTick;
  stepBlink(blink, settings, tickState.tick);
  if (pose.blinkStartTick !== blink.startTick) pose.blinkStartTick = blink.startTick;
  if (pose.blinkEndTick !== blink.endTick) pose.blinkEndTick = blink.endTick;
  if (tickState.writeRows) binding.morphs[settings.morphSlot] = blink.weight;
}
