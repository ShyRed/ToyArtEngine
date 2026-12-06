/**
 * The layer plan (AUD-06, M15 contract §5.2, ADR 0098), pure: which Music Layers are on from a
 * bar boundary, decided from the Intensity, the `setLayer` overrides and the hold rule.
 *
 * {@link planLayers} is the contract's function; {@link LayerPlan} is the same rule applied in
 * place, so the conductor evaluates a boundary without allocating.
 *
 * @module
 */

import type { MusicLayerSpec } from "@toyart/procgen";
import { LAYER_HOLD_BARS } from "../audio_constants.ts";

/** One layer's state from a boundary on. */
export interface LayerState {
  readonly name: string;
  /** On at the heard time. */
  readonly active: boolean;
  /** Override from setLayer: true/false, or null (follows intensity). */
  readonly override: boolean | null;
  /** Bar from which the current on/off state holds. */
  readonly sinceBar: number;
}

/** A {@link LayerState} the plan updates in place. */
export type MutableLayerState = { -readonly [K in keyof LayerState]: LayerState[K] };

/**
 * Whether a layer is wanted on: its override when set, else `intensity ≥ threshold` (a null
 * threshold is only reached through an override).
 */
export function layerWanted(
  spec: MusicLayerSpec,
  intensity: number,
  override: boolean | null,
): boolean {
  if (override !== null) return override;
  return spec.threshold !== null && intensity >= spec.threshold;
}

/**
 * Applies the rule to one layer at `bar` and reports whether its on/off state changed. A layer
 * that turned on stays on at least `LAYER_HOLD_BARS` bars unless an override turns it off.
 */
function applyLayer(
  spec: MusicLayerSpec,
  state: MutableLayerState,
  intensity: number,
  override: boolean | null,
  bar: number,
): boolean {
  state.override = override;
  let wanted = layerWanted(spec, intensity, override);
  const held = state.active && override === null && bar - state.sinceBar < LAYER_HOLD_BARS;
  if (!wanted && held) wanted = true;
  if (wanted === state.active) return false;
  state.active = wanted;
  state.sinceBar = bar;
  return true;
}

/** Decides each layer's state for the boundary at `bar` from the intensity, overrides and hold. */
export function planLayers(
  layers: readonly MusicLayerSpec[],
  previous: readonly LayerState[],
  intensity: number,
  overrides: ReadonlyMap<string, boolean>,
  bar: number,
): LayerState[] {
  return layers.map((spec) => {
    const before = previous.find((state) => state.name === spec.name);
    const override = overrides.get(spec.name) ?? null;
    if (before === undefined) {
      return {
        name: spec.name,
        active: layerWanted(spec, intensity, override),
        override,
        sinceBar: bar,
      };
    }
    const state: MutableLayerState = { ...before };
    applyLayer(spec, state, intensity, override, bar);
    return state;
  });
}

/** The layer states of one score run, updated in place on each boundary. */
export class LayerPlan {
  /** One state per layer of the score, in score order. */
  readonly states: readonly MutableLayerState[];
  readonly #layers: readonly MusicLayerSpec[];

  /** States from the score's first boundary at `bar` (no hold applies yet). */
  constructor(
    layers: readonly MusicLayerSpec[],
    intensity: number,
    overrides: ReadonlyMap<string, boolean>,
    bar: number,
  ) {
    this.#layers = layers;
    this.states = planLayers(layers, [], intensity, overrides, bar) as MutableLayerState[];
  }

  /**
   * Re-plans the boundary at `bar`; returns a bit mask of the layers whose on/off state changed
   * (bit i = layer i; scores have at most 8 layers). Allocates nothing.
   */
  apply(intensity: number, overrides: ReadonlyMap<string, boolean>, bar: number): number {
    let changed = 0;
    const layers = this.#layers;
    for (let i = 0; i < layers.length; i++) {
      const spec = layers[i];
      const override = overrides.get(spec.name);
      const value = override === undefined ? null : override;
      if (applyLayer(spec, this.states[i], intensity, value, bar)) changed |= 1 << i;
    }
    return changed;
  }
}
