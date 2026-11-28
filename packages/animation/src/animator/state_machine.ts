/**
 * One layer's state machine for one Tick (ANI-05, M04 §13.3 steps 2–4): transitions, the phase
 * clock of the current and the fading-out state (with blend weights, `nativeSpeed` rates and phase
 * sync) and the crossfade. Pure: it reads the compiled layer and the param values and writes the
 * layer's `animatorPose.layers` element plus a {@link LayerStep} scratch; the System turns that into
 * pose rows and events. Allocation-free (numbers travel in holders, never as call arguments).
 *
 * @module
 */

import { curveIO, easeCurveIO } from "@toyart/core";
import { blend1dInto, blend2dInto, BlendInput, blendRatesInto } from "./blend_spaces.ts";
import { EventWindow } from "./clip_events.ts";
import {
  type CompiledLayer,
  type CompiledState,
  type CompiledTransition,
  MAX_POSE_ROWS,
  OP_EQ,
  OP_GE,
  OP_GT,
  OP_LE,
  OP_LT,
  OP_NE,
  STATE_BLEND1D,
  STATE_CLIP,
} from "./compiled_graph.ts";
import type { LayerStateData } from "./pose_values.ts";

/** Inputs and outputs of {@link stepLayer}, reused across layers and Entities. */
export class LayerStep {
  /** In: seconds per Tick. */
  dt = 1 / 60;
  /** In: `animator.speed`. */
  speed = 1;
  /** In: Ticks per second (crossfade lengths). */
  tickRate = 60;

  /** Out: the current state and its point weights after this Tick. */
  current: CompiledState | null = null;
  readonly currentWeights = new Float64Array(MAX_POSE_ROWS);
  /** Out: the fading-out state (null when none) and its point weights. */
  previous: CompiledState | null = null;
  readonly previousWeights = new Float64Array(MAX_POSE_ROWS);
  /** Out: crossfade weight of the current state (1 without a fade); the previous gets 1 − fade. */
  fade = 1;
  /** Out: the layer weight (constant or param, 0..1). */
  layerWeight = 1;
  /** Out: true when a transition fired this Tick. */
  fired = false;
  /** Out: the current state's dominant point (largest weight; ties: the earlier point). */
  dominantPoint = 0;
  /** Out: the dominant clip's clock window this Tick (for clip events). */
  readonly events = new EventWindow();

  /** Scratch: blend position and per-point rates. */
  readonly blend = new BlendInput();
  readonly rates = new Float64Array(MAX_POSE_ROWS);
  /** Scratch: Σ wᵢ · rᵢ / durationᵢ of the state just evaluated. */
  advance = 0;
}

/**
 * Advance one layer by one Tick. `cycled[layerIndex]` is 1 once the current looping state has
 * completed a cycle (the `atEnd` rule for looping states); it is kept by the caller per Entity.
 */
export function stepLayer(
  layer: CompiledLayer,
  value: LayerStateData,
  params: Float64Array,
  step: LayerStep,
  cycled: Uint8Array,
  layerIndex: number,
): void {
  let stateIndex = layer.stateIndex.get(value.state);
  if (stateIndex === undefined) {
    enterLayer(layer, value);
    cycled[layerIndex] = 0;
    stateIndex = layer.entry;
  }
  step.fired = false;
  const fired = firstTransition(layer, stateIndex, value, params, cycled[layerIndex] === 1);
  if (fired !== null) {
    fire(layer, fired, value, params, step);
    cycled[layerIndex] = 0;
    stateIndex = fired.to;
  }

  let previousIndex = value.previous === "" ? -1 : layer.stateIndex.get(value.previous) ?? -1;
  step.fade = 1;
  if (previousIndex >= 0 && value.fadeTicks > 0) {
    curveIO[0] = value.fadeElapsed / value.fadeTicks;
    easeCurveIO("easeInOutSine");
    step.fade = curveIO[1];
  } else if (previousIndex >= 0 || value.previous !== "") {
    clearFade(value);
    previousIndex = -1;
  }

  const current = layer.states[stateIndex];
  step.current = current;
  stateAdvance(current, params, step.currentWeights, step);
  const before = value.phase;
  let phase = before + step.dt * step.speed * current.speed * step.advance;
  let wrapped = false;
  if (current.loop) {
    if (phase >= 1) {
      phase -= Math.floor(phase);
      wrapped = true;
      cycled[layerIndex] = 1;
    }
  } else if (phase > 1) phase = 1;
  value.phase = phase;
  value.stateTicks += 1;
  const dominant = dominantPoint(current, step.currentWeights);
  step.dominantPoint = dominant;
  const window = step.events;
  window.from = before * current.durations[dominant];
  window.to = phase * current.durations[dominant];
  window.wrapped = wrapped;

  step.previous = null;
  if (previousIndex >= 0) {
    const previous = layer.states[previousIndex];
    step.previous = previous;
    stateAdvance(previous, params, step.previousWeights, step);
    let previousPhase = value.previousPhase +
      step.dt * step.speed * previous.speed * step.advance;
    if (previous.loop) previousPhase -= Math.floor(previousPhase);
    else if (previousPhase > 1) previousPhase = 1;
    value.previousPhase = previousPhase;
    value.fadeElapsed += 1;
    if (value.fadeElapsed >= value.fadeTicks) clearFade(value);
  }

  const weightParam = layer.weightParam;
  if (weightParam < 0) step.layerWeight = layer.weight;
  else {
    const weight = params[weightParam];
    step.layerWeight = weight < 0 ? 0 : weight > 1 ? 1 : weight;
  }
}

/** Put the layer into its entry state: phase 0, no fade. */
export function enterLayer(layer: CompiledLayer, value: LayerStateData): void {
  value.state = layer.states[layer.entry].name;
  value.phase = 0;
  value.stateTicks = 0;
  clearFade(value);
}

/** Mark a layer element as unused (a graph with fewer layers). */
export function clearLayer(value: LayerStateData): void {
  value.state = "";
  value.phase = 0;
  value.stateTicks = 0;
  clearFade(value);
}

function clearFade(value: LayerStateData): void {
  value.previous = "";
  value.previousPhase = 0;
  value.fadeTicks = 0;
  value.fadeElapsed = 0;
}

/** The first transition in list order whose source, conditions and `atEnd` hold, or null. */
function firstTransition(
  layer: CompiledLayer,
  stateIndex: number,
  value: LayerStateData,
  params: Float64Array,
  cycledOnce: boolean,
): CompiledTransition | null {
  const transitions = layer.transitions;
  for (let i = 0; i < transitions.length; i++) {
    const transition = transitions[i];
    if (transition.from >= 0 ? transition.from !== stateIndex : transition.to === stateIndex) {
      continue;
    }
    if (!conditionsHold(transition, params)) continue;
    if (transition.atEnd) {
      const ended = layer.states[stateIndex].loop ? cycledOnce : value.phase >= 1;
      if (!ended) continue;
    }
    return transition;
  }
  return null;
}

/** True when every condition of `transition` holds. */
function conditionsHold(transition: CompiledTransition, params: Float64Array): boolean {
  const indices = transition.conditionParams;
  for (let i = 0; i < indices.length; i++) {
    const value = params[indices[i]];
    const target = transition.conditionValues[i];
    switch (transition.conditionOps[i]) {
      case OP_EQ:
        if (!(value === target)) return false;
        break;
      case OP_NE:
        if (!(value !== target)) return false;
        break;
      case OP_LT:
        if (!(value < target)) return false;
        break;
      case OP_LE:
        if (!(value <= target)) return false;
        break;
      case OP_GT:
        if (!(value > target)) return false;
        break;
      case OP_GE:
        if (!(value >= target)) return false;
        break;
    }
  }
  return true;
}

/** Fire `transition`: the current state fades out (replacing any fading-out state). */
function fire(
  layer: CompiledLayer,
  transition: CompiledTransition,
  value: LayerStateData,
  params: Float64Array,
  step: LayerStep,
): void {
  value.previous = value.state;
  value.previousPhase = value.phase;
  value.state = layer.states[transition.to].name;
  value.phase = 0;
  value.stateTicks = 0;
  value.fadeTicks = Math.round(transition.fadeS * step.tickRate);
  value.fadeElapsed = 0;
  const triggers = transition.triggers;
  for (let i = 0; i < triggers.length; i++) params[triggers[i]] = 0;
  step.fired = true;
}

/**
 * Point weights of `state` into `weights`, and `step.advance` = Σ wᵢ · rᵢ / durationᵢ (the phase
 * sync of §13.3 step 3: every clip stays on the same foot, each near its native speed).
 */
function stateAdvance(
  state: CompiledState,
  params: Float64Array,
  weights: Float64Array,
  step: LayerStep,
): void {
  const blend = step.blend;
  const durations = state.durations;
  if (state.kind === STATE_CLIP) {
    weights[0] = 1;
    step.advance = 1 / durations[0];
    return;
  }
  if (state.kind === STATE_BLEND1D) {
    blend.x = params[state.paramX];
    blend.speed = blend.x;
    blend1dInto(state.xs, blend, weights);
  } else {
    blend.x = params[state.paramX];
    blend.y = params[state.paramY];
    blend.speed = Math.sqrt(blend.x * blend.x + blend.y * blend.y);
    blend2dInto(state.xs, state.ys, blend, weights);
  }
  blendRatesInto(state.nativeSpeeds, blend, step.rates);
  let advance = 0;
  for (let i = 0; i < durations.length; i++) {
    advance += weights[i] * step.rates[i] / durations[i];
  }
  step.advance = advance;
}

/** The point with the largest weight (ties: the earlier point). */
function dominantPoint(state: CompiledState, weights: Float64Array): number {
  let dominant = 0;
  for (let i = 1; i < state.clips.length; i++) if (weights[i] > weights[dominant]) dominant = i;
  return dominant;
}
