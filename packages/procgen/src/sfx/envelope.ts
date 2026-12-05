/**
 * The SFX envelope (M14 contract §9.2): linear attack to 1, sustain at `sustainLevel`, then an
 * exponential decay that reaches −60 dB at its end and is pulled to exactly 0 there.
 *
 * @module
 */

import { SFX_SUSTAIN_SETTLE_MS } from "./sfx_constants.ts";

/** −60 dB as a linear gain. */
const MINUS_60_DB = 0.001;
const LN_MINUS_60_DB = Math.log(MINUS_60_DB);

/** Envelope times in seconds (already scaled by grains and `decayScale`). */
export interface EnvelopeTimes {
  readonly attack: number;
  readonly sustain: number;
  readonly decay: number;
  /** 0..1. */
  readonly sustainLevel: number;
}

/** Total length of an envelope, seconds. */
export function envelopeDuration(times: EnvelopeTimes): number {
  return times.attack + times.sustain + times.decay;
}

/**
 * The envelope level at `t` seconds after its start. A `sustainLevel` below 1 settles from the
 * attack peak within `SFX_SUSTAIN_SETTLE_MS` (linear), so the change never clicks. The decay starts
 * from the level the sustain ends at (1 when there is no sustain).
 */
export function envelopeAt(times: EnvelopeTimes, t: number): number {
  if (t < 0) return 0;
  if (t < times.attack) return t / times.attack;
  const sinceAttack = t - times.attack;
  if (sinceAttack < times.sustain) return sustainAt(times, sinceAttack);
  const sinceSustain = sinceAttack - times.sustain;
  if (sinceSustain >= times.decay) return 0;
  const start = times.sustain > 0 ? sustainAt(times, times.sustain) : 1;
  const u = sinceSustain / times.decay;
  return start * (Math.exp(u * LN_MINUS_60_DB) - MINUS_60_DB) / (1 - MINUS_60_DB);
}

function sustainAt(times: EnvelopeTimes, sinceAttack: number): number {
  const settle = SFX_SUSTAIN_SETTLE_MS / 1000;
  if (times.sustainLevel >= 1 || sinceAttack >= settle) return times.sustainLevel;
  return 1 + (times.sustainLevel - 1) * (sinceAttack / settle);
}
