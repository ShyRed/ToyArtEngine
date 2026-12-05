/**
 * Synthesized reverb impulse responses (M14 contract §5.6): stereo exponentially decaying noise
 * with a pre-delay and one-pole damping, seeded through core's PRNG. Pure: the same sample rate,
 * parameters and seed give the same samples.
 *
 * @module
 */

import { SeededRandom } from "@toyart/core";
import type { ResolvedAudioFeel } from "../runtime/runtime_types.ts";

/** The reverb presets a Reverb Zone can name; `feel` is the Audio Feel's reverb outside zones. */
export const REVERB_PRESET_NAMES = ["toyBox", "room", "cave", "feel"] as const;
/** A reverb preset name. */
export type ReverbPresetName = typeof REVERB_PRESET_NAMES[number];

/** Shape of one impulse response. */
export interface ImpulseResponseParams {
  /** Time to decay by 60 dB, s. */
  readonly decayS: number;
  readonly preDelayMs: number;
  /** One-pole low-pass cutoff of the noise, Hz. */
  readonly dampingHz: number;
}

/** A zone reverb preset: its IR shape and default wet. */
export interface ReverbPreset extends ImpulseResponseParams {
  readonly defaultWet: number;
}

/** The zone reverb presets of §5.6 (TUNED). */
export const REVERB_PRESETS: Readonly<Record<Exclude<ReverbPresetName, "feel">, ReverbPreset>> = {
  toyBox: { decayS: 0.8, preDelayMs: 10, dampingHz: 7000, defaultWet: 0.12 },
  room: { decayS: 1.2, preDelayMs: 15, dampingHz: 5000, defaultWet: 0.16 },
  cave: { decayS: 2.6, preDelayMs: 30, dampingHz: 2500, defaultWet: 0.3 },
};

/** Pre-delay and damping of the `feel` reverb; decay and wet come from the Audio Feel. */
export const FEEL_REVERB = { preDelayMs: 10, dampingHz: 6000 } as const;

/** Seed of every synthesized IR (one fixed seed: the same preset always sounds the same). */
export const IMPULSE_RESPONSE_SEED = 0x7e7e4b;

/** Longest IR, s (keeps a mistyped Audio Feel decay from allocating minutes of samples). */
const MAX_DECAY_S = 10;
/** ln(1000): amplitude factor of a 60 dB decay. */
const LN_60_DB = 6.907755278982137;

/** The IR shape of `name` (`feel` from the Audio Feel). */
export function reverbParams(
  name: ReverbPresetName,
  feel: Pick<ResolvedAudioFeel, "reverb">,
): ImpulseResponseParams {
  if (name === "feel") {
    return {
      decayS: feel.reverb.decayS,
      preDelayMs: FEEL_REVERB.preDelayMs,
      dampingHz: FEEL_REVERB.dampingHz,
    };
  }
  return REVERB_PRESETS[name];
}

/** The default wet of `name` (`feel`: the Audio Feel's `reverb.wet`). */
export function reverbDefaultWet(
  name: ReverbPresetName,
  feel: Pick<ResolvedAudioFeel, "reverb">,
): number {
  return name === "feel" ? feel.reverb.wet : REVERB_PRESETS[name].defaultWet;
}

/** Samples of an IR: pre-delay plus the decay time. */
export function impulseResponseLength(sampleRate: number, params: ImpulseResponseParams): number {
  const decayS = Math.min(Math.max(params.decayS, 0.01), MAX_DECAY_S);
  return Math.max(1, Math.round((params.preDelayMs / 1000 + decayS) * sampleRate));
}

/** The two channels of a stereo IR. */
export interface ImpulseResponse {
  readonly left: Float32Array;
  readonly right: Float32Array;
}

/**
 * Synthesizes a stereo IR: silence for the pre-delay, then uniform noise (independent per
 * channel) through a one-pole low-pass at `dampingHz`, under an exponential envelope that falls
 * 60 dB over `decayS`. Peak-normalized to 1.
 */
export function impulseResponse(
  sampleRate: number,
  params: ImpulseResponseParams,
  seed: number = IMPULSE_RESPONSE_SEED,
): ImpulseResponse {
  const length = impulseResponseLength(sampleRate, params);
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  const random = new SeededRandom(seed >>> 0);
  const preDelay = Math.min(length - 1, Math.round((params.preDelayMs / 1000) * sampleRate));
  const decaySamples = Math.max(1, length - preDelay);
  const alpha = 1 - Math.exp((-2 * Math.PI * params.dampingHz) / sampleRate);
  let lowLeft = 0;
  let lowRight = 0;
  let peak = 0;
  const work = new Float64Array(length * 2);
  for (let i = preDelay; i < length; i++) {
    const envelope = Math.exp((-LN_60_DB * (i - preDelay)) / decaySamples);
    lowLeft += alpha * (random.range(-1, 1) - lowLeft);
    lowRight += alpha * (random.range(-1, 1) - lowRight);
    const l = lowLeft * envelope;
    const r = lowRight * envelope;
    work[i * 2] = l;
    work[i * 2 + 1] = r;
    peak = Math.max(peak, Math.abs(l), Math.abs(r));
  }
  const scale = peak > 0 ? 1 / peak : 0;
  for (let i = 0; i < length; i++) {
    left[i] = work[i * 2] * scale;
    right[i] = work[i * 2 + 1] * scale;
  }
  return { left, right };
}
