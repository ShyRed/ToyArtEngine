/**
 * Reverb Zones (AUD-10, M14 contract §10): each Frame, the weight of the listener in every
 * `reverbZone`; the active zone (priority, then weight) sets the reverb preset with its wet scaled
 * by the weight, and its `lowpassHz` muffles sfx, ambience and voice, lerped by the weight.
 * Outside every zone the Audio Feel's reverb (`feel`) plays. Allocation-free in steady state.
 *
 * @module
 */

import type { Query, Vec3, World } from "@toyart/core";
import type { MixerNodes, ResolvedAudioFeel } from "../runtime/runtime_types.ts";
import {
  FEEL_REVERB,
  type ImpulseResponseParams,
  REVERB_PRESETS,
  type ReverbPresetName,
} from "../mixer/impulse_response.ts";
import type { ReverbSend } from "../mixer/reverb_send.ts";
import type { ReverbZoneData, TransformData } from "../sources/component_reads.ts";
import { pickActiveZone, writeZoneWeight } from "./zone_eval.ts";

/**
 * The open cutoff as an unexported constant: V8 folds it into the per-Frame lerp, while an
 * exported or imported binding there boxes the computed doubles.
 */
const OPEN_HZ = 22000;
/** The cutoff that means "open" when lerping a zone low-pass, Hz. */
export const LOWPASS_OPEN_HZ = OPEN_HZ;
/** Low-pass changes smaller than this are not sent to the mixer, Hz. */
const LOWPASS_EPSILON_HZ = 1;
/** Wet changes smaller than this are not sent to the reverb. */
const WET_EPSILON = 1e-4;
/** The Audio Feel's reverb decay is quantized to 1 / this seconds (0.05 s) before it picks an IR. */
const DECAY_STEPS_PER_S = 20;
/** Index of the wet in the target arrays. */
const WET = 0;
/** Index of the low-pass in the target arrays. */
const LOWPASS = 1;

/** A mutable IR shape (the `feel` reverb follows the Audio Feel without allocating). */
interface MutableParams {
  decayS: number;
  preDelayMs: number;
  dampingHz: number;
}

/** Evaluates Reverb Zones against the listener once per Frame. */
export class ReverbZones {
  readonly #reverb: ReverbSend;
  readonly #mixer: MixerNodes;
  readonly #feelParams: MutableParams = {
    decayS: 1,
    preDelayMs: FEEL_REVERB.preDelayMs,
    dampingHz: FEEL_REVERB.dampingHz,
  };
  #world: World | null = null;
  #query: Query<"reverbZone" | "transform"> | null = null;
  #weights = new Float64Array(8);
  #priorities = new Float64Array(8);
  /**
   * This Frame's [wet, low-pass Hz] and the values last sent. Numbers stay in typed arrays and the
   * reverb and mixer are only called on a change: a fractional double passed to a call is boxed.
   */
  readonly #target = new Float64Array(2);
  readonly #applied = new Float64Array([NaN, 0]);
  #appliedName: ReverbPresetName | null = null;

  /** Drives `reverb` and the mixer's zone low-pass. */
  constructor(reverb: ReverbSend, mixer: MixerNodes) {
    this.#reverb = reverb;
    this.#mixer = mixer;
  }

  /** The zone low-pass last sent to the mixer (0 = off). */
  get lowpassHz(): number {
    return this.#applied[LOWPASS];
  }

  /** Picks and applies the reverb for a listener at `listener` (call once per Frame). */
  update(world: World, listener: Readonly<Vec3>, feel: ResolvedAudioFeel): void {
    const query = this.#queryOf(world);
    const count = query.size;
    if (count > this.#weights.length) this.#grow(count);
    const entities = query.entities;
    for (let i = 0; i < count; i++) {
      const zone: ReverbZoneData = entities[i].reverbZone;
      const transform: TransformData = entities[i].transform;
      writeZoneWeight(this.#weights, i, zone, transform.position, transform.rotation, listener);
      this.#priorities[i] = zone.priority;
    }
    const active = pickActiveZone(this.#priorities, this.#weights, count);
    let name: ReverbPresetName;
    let params: ImpulseResponseParams;
    let paramsChanged = false;
    if (active < 0) {
      name = "feel";
      params = this.#feelParams;
      // The IR is discrete: a lerping Audio Feel would otherwise synthesize a new one every Frame.
      const decayS = Math.round(feel.reverb.decayS * DECAY_STEPS_PER_S) / DECAY_STEPS_PER_S;
      paramsChanged = this.#feelParams.decayS !== decayS;
      this.#feelParams.decayS = decayS;
      this.#target[WET] = feel.reverb.wet;
      this.#target[LOWPASS] = 0;
    } else {
      const zone: ReverbZoneData = entities[active].reverbZone;
      const weight = this.#weights[active];
      name = zone.preset;
      params = REVERB_PRESETS[zone.preset];
      this.#target[WET] = (zone.wet < 0 ? REVERB_PRESETS[zone.preset].defaultWet : zone.wet) *
        weight;
      this.#target[LOWPASS] = zone.lowpassHz > 0
        ? OPEN_HZ + (zone.lowpassHz - OPEN_HZ) * weight
        : 0;
    }
    if (
      name !== this.#appliedName || paramsChanged ||
      !(Math.abs(this.#target[WET] - this.#applied[WET]) <= WET_EPSILON)
    ) {
      this.#appliedName = name;
      this.#applied[WET] = this.#target[WET];
      // A switch that waits for the idle convolver's fade-out is tried again next Frame.
      if (!this.#reverb.apply(name, params, this.#applied[WET])) this.#appliedName = null;
    }
    this.#sendLowpass();
  }

  /** Sends the target low-pass when it turned on or off or moved by at least 1 Hz. */
  #sendLowpass(): void {
    const target = this.#target[LOWPASS];
    const applied = this.#applied[LOWPASS];
    if (target === applied) return;
    if (target !== 0 && applied !== 0 && Math.abs(target - applied) < LOWPASS_EPSILON_HZ) return;
    this.#applied[LOWPASS] = target;
    this.#mixer.setZoneLowpass(this.#applied[LOWPASS]);
  }

  #queryOf(world: World): Query<"reverbZone" | "transform"> {
    if (world !== this.#world || this.#query === null) {
      this.#world = world;
      this.#query = world.query({ with: ["reverbZone", "transform"] });
    }
    return this.#query;
  }

  #grow(count: number): void {
    const size = Math.max(count, this.#weights.length * 2);
    this.#weights = new Float64Array(size);
    this.#priorities = new Float64Array(size);
  }
}
