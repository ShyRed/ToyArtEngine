/**
 * The reverb send (M14 contract §5.2, §5.6): `mixer.reverbInput → convolver A/B → wet A/B →
 * mixer.reverbReturn`. Two convolvers crossfade over {@link REVERB_CROSSFADE_S} when the active
 * reverb changes; synthesized IRs are cached per preset shape (one context, one sample rate; the
 * {@link REVERB_IR_CACHE_SIZE} most recently used). A convolver gets a new IR only once its
 * previous fade-out is done.
 *
 * The active reverb's wet is applied on the return gains; since the reverb path is linear this
 * equals scaling every voice's send by the wet, as §5.6 describes.
 *
 * @module
 */

import type { MixerNodes } from "../runtime/runtime_types.ts";
import {
  impulseResponse,
  type ImpulseResponseParams,
  type ReverbPresetName,
} from "./impulse_response.ts";

/** Crossfade between two reverbs, s (TUNED). */
export const REVERB_CROSSFADE_S = 0.5;
/** Ramp of wet changes of the same reverb, s (the mixer's `MIX_RAMP_S`). */
const WET_RAMP_S = 0.05;
/** Wet changes smaller than this are not scheduled. */
const WET_EPSILON = 1e-4;
/** Most synthesized IRs kept; the least recently used is dropped beyond it (TUNED). */
export const REVERB_IR_CACHE_SIZE = 8;

/** One convolver and its return gain. */
interface ReverbSlot {
  readonly convolver: ConvolverNode;
  readonly wet: GainNode;
  name: ReverbPresetName | null;
  decayS: number;
  preDelayMs: number;
  dampingHz: number;
  level: number;
  /** Context time its last fade-out is done; its IR must not change before (it still rings). */
  silentAt: number;
}

/** The two-convolver reverb between the voice sends and the master input. */
export class ReverbSend {
  readonly #context: BaseAudioContext;
  readonly #slots: readonly [ReverbSlot, ReverbSlot];
  readonly #irCache = new Map<string, AudioBuffer>();
  #active = 0;

  /** Builds both convolver paths between `mixer.reverbInput` and `mixer.reverbReturn`. */
  constructor(context: BaseAudioContext, mixer: MixerNodes) {
    this.#context = context;
    const slot = (): ReverbSlot => {
      const convolver = context.createConvolver();
      const wet = context.createGain();
      wet.gain.value = 0;
      mixer.reverbInput.connect(convolver);
      convolver.connect(wet);
      wet.connect(mixer.reverbReturn);
      return {
        convolver,
        wet,
        name: null,
        decayS: 0,
        preDelayMs: 0,
        dampingHz: 0,
        level: 0,
        silentAt: 0,
      };
    };
    this.#slots = [slot(), slot()];
  }

  /** The active reverb preset name ("feel" until a zone applies one). */
  get name(): ReverbPresetName {
    return this.#slots[this.#active].name ?? "feel";
  }

  /** The active wet level. */
  get wet(): number {
    return this.#slots[this.#active].level;
  }

  /** IRs synthesized so far. */
  get cachedImpulseResponses(): number {
    return this.#irCache.size;
  }

  /**
   * Makes `name` with `params` the active reverb at `wet` (call every Frame). Allocation-free while
   * the reverb is unchanged; a new reverb loads its IR into the idle convolver and crossfades.
   *
   * Returns false when the switch had to wait: the idle convolver is still fading out from an
   * earlier switch, and replacing its IR would cut its tail. Call again on a later Frame.
   */
  apply(name: ReverbPresetName, params: ImpulseResponseParams, wet: number): boolean {
    const active = this.#slots[this.#active];
    if (sameReverb(active, name, params)) {
      if (Math.abs(active.level - wet) > WET_EPSILON) {
        setLevel(active, wet, this.#context.currentTime, WET_RAMP_S);
      }
      return true;
    }
    const now = this.#context.currentTime;
    const next = this.#slots[1 - this.#active];
    if (!sameReverb(next, name, params)) {
      if (now < next.silentAt) return false;
      next.convolver.buffer = this.#impulseBuffer(name, params);
      next.name = name;
      next.decayS = params.decayS;
      next.preDelayMs = params.preDelayMs;
      next.dampingHz = params.dampingHz;
    }
    if (active.level > 0) active.silentAt = now + REVERB_CROSSFADE_S;
    setLevel(active, 0, now, REVERB_CROSSFADE_S);
    setLevel(next, wet, now, REVERB_CROSSFADE_S);
    this.#active = 1 - this.#active;
    return true;
  }

  /** Disconnects both paths. */
  dispose(): void {
    for (const slot of this.#slots) {
      slot.convolver.disconnect();
      slot.wet.disconnect();
    }
  }

  #impulseBuffer(name: ReverbPresetName, params: ImpulseResponseParams): AudioBuffer {
    const key = `${name}|${params.decayS}|${params.preDelayMs}|${params.dampingHz}`;
    let buffer = this.#irCache.get(key);
    if (buffer === undefined) {
      const sampleRate = this.#context.sampleRate;
      const ir = impulseResponse(sampleRate, params);
      buffer = this.#context.createBuffer(2, ir.left.length, sampleRate);
      buffer.copyToChannel(ir.left as Float32Array<ArrayBuffer>, 0);
      buffer.copyToChannel(ir.right as Float32Array<ArrayBuffer>, 1);
    } else this.#irCache.delete(key);
    // Map order is insertion order: re-inserting marks the key as the most recently used.
    this.#irCache.set(key, buffer);
    if (this.#irCache.size > REVERB_IR_CACHE_SIZE) {
      this.#irCache.delete(this.#irCache.keys().next().value!);
    }
    return buffer;
  }
}

function sameReverb(
  slot: ReverbSlot,
  name: ReverbPresetName,
  params: ImpulseResponseParams,
): boolean {
  return slot.name === name && slot.decayS === params.decayS &&
    slot.preDelayMs === params.preDelayMs && slot.dampingHz === params.dampingHz;
}

/**
 * Ramps a slot's return gain toward `level` (about 98 % there after `rampS`). A new target event
 * starts from the value the previous one reached, so nothing needs cancelling.
 */
function setLevel(slot: ReverbSlot, level: number, now: number, rampS: number): void {
  slot.level = level;
  slot.wet.gain.setTargetAtTime(level, now, rampS / 4);
}
