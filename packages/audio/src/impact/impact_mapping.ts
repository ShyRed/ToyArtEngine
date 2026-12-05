/**
 * Pure impact mapping (AUD-12, M14 contract §12): force → volume and pitch, the Surface of a
 * body, which body of a contact sounds, and the fixed pair table that turns per-Tick contact
 * forces into rising edges. Allocation-free.
 *
 * @module
 */

import { FAMILY_SURFACES, isSurface, type Surface } from "./surfaces.ts";

/** Contact pairs the rising-edge table tracks; the least recently seen is evicted (TUNED). */
export const IMPACT_PAIR_SLOTS = 128;
/** Most impact sounds per Tick, strongest first (TUNED). */
export const IMPACT_SOUNDS_PER_TICK = 8;
/** Voice priority of impact sounds. */
export const IMPACT_PRIORITY = 128;
/** Volume range below the Component's volume at `minForce`, dB. */
const IMPACT_RANGE_DB = 24;

/** `t = clamp((force − minForce) / (maxForce − minForce), 0, 1)`. */
export function impactStrength(force: number, minForce: number, maxForce: number): number {
  const span = maxForce - minForce;
  if (!(span > 0)) return force >= maxForce ? 1 : 0;
  const t = (force - minForce) / span;
  return t <= 0 ? 0 : t >= 1 ? 1 : t;
}

/** `volumeDb = componentVolume − 24 + 24·√t`. */
export function impactVolumeDb(strength: number, componentVolumeDb: number): number {
  return componentVolumeDb - IMPACT_RANGE_DB + IMPACT_RANGE_DB * Math.sqrt(strength);
}

/** `pitch = 0.94 + 0.12·t`. */
export function impactPitch(strength: number): number {
  return 0.94 + 0.12 * strength;
}

/**
 * The Surface of a body: the Component's `surface` unless it is `auto`, else from its Material
 * Family; no mesh (null) or an unknown family → plastic.
 */
export function surfaceOf(surfaceField: string, family: string | null): Surface {
  if (surfaceField !== "auto" && isSurface(surfaceField)) return surfaceField;
  if (family !== null && Object.hasOwn(FAMILY_SURFACES, family)) return FAMILY_SURFACES[family];
  return "plastic";
}

/** Which body of a contact sounds. */
export const SOUNDING_NONE = -1;
/** Body `a` sounds. */
export const SOUNDING_A = 0;
/** Body `b` sounds. */
export const SOUNDING_B = 1;

/**
 * Picks the sounding body: the one with `impactSound`; if both have one, the dynamic body (a
 * static body never sounds when the other has `impactSound`); if both are dynamic, the softer
 * Surface (lower softness rank); remaining ties pick `a`.
 */
export function chooseSounding(
  aHasSound: boolean,
  aDynamic: boolean,
  aSoftness: number,
  bHasSound: boolean,
  bDynamic: boolean,
  bSoftness: number,
): number {
  if (!aHasSound) return bHasSound ? SOUNDING_B : SOUNDING_NONE;
  if (!bHasSound) return SOUNDING_A;
  if (aDynamic !== bDynamic) return aDynamic ? SOUNDING_A : SOUNDING_B;
  if (aDynamic && bSoftness < aSoftness) return SOUNDING_B;
  return SOUNDING_A;
}

/**
 * Rising-edge state of contact pairs in {@link IMPACT_PAIR_SLOTS} fixed slots. A pair sounds when
 * its force crosses `minForce` upward: on the first event of a contact (no event in the previous
 * Tick, or a new pair) or after its force fell below `minForce`.
 */
export class ImpactPairTable {
  readonly #low: Int32Array;
  readonly #high: Int32Array;
  readonly #above: Uint8Array;
  readonly #lastTick: Float64Array;

  /** `slots` defaults to {@link IMPACT_PAIR_SLOTS}. */
  constructor(slots: number = IMPACT_PAIR_SLOTS) {
    this.#low = new Int32Array(slots);
    this.#high = new Int32Array(slots);
    this.#above = new Uint8Array(slots);
    this.#lastTick = new Float64Array(slots).fill(-Infinity);
  }

  /** Pairs tracked now. */
  get size(): number {
    let count = 0;
    for (let i = 0; i < this.#low.length; i++) if (this.#low[i] !== 0) count++;
    return count;
  }

  /**
   * Records the pair `(a, b)` (Entity ids > 0) in `tick` with the force `aboveMin` or not, and
   * returns true on a rising edge.
   */
  observe(a: number, b: number, tick: number, aboveMin: boolean): boolean {
    const low = a < b ? a : b;
    const high = a < b ? b : a;
    let slot = -1;
    let victim = 0;
    for (let i = 0; i < this.#low.length; i++) {
      if (this.#low[i] === low && this.#high[i] === high) {
        slot = i;
        break;
      }
      if (this.#lastTick[i] < this.#lastTick[victim]) victim = i;
    }
    let wasAbove = false;
    if (slot < 0) {
      slot = victim;
      this.#low[slot] = low;
      this.#high[slot] = high;
    } else {
      wasAbove = this.#above[slot] === 1 && this.#lastTick[slot] >= tick - 1;
    }
    this.#above[slot] = aboveMin ? 1 : 0;
    this.#lastTick[slot] = tick;
    return aboveMin && !wasAbove;
  }
}
