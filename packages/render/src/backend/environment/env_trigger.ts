/**
 * When the environment map regenerates (REN-33; M21 contract §5.2): at start, after a Quality
 * switch and on `invalidate()` (all three: "pending", at once), and when the resolved light inputs
 * moved more than {@link ENVIRONMENT_CHANGE_DELTA_E} since the last regeneration, at most once per
 * {@link ENVIRONMENT_MIN_INTERVAL_S} of render time. Never per Frame. While render time is frozen
 * (§16) the interval cannot elapse, so a frozen clock regenerates on `invalidate()` or as soon as
 * the style moves the inputs.
 *
 * Light inputs: the OKLab colours of `sky.zenith`, `sky.horizon`, `sky.ground`, `sky.sun.color` and
 * `fog.color` (ΔE = Euclidean OKLab distance), the sun's strength (`enabled × intensity`) and
 * `fog.skyAmount` (absolute change against the same threshold), and the sun direction (2°). Pure
 * and allocation-free.
 *
 * @module
 */

import type { Vec3 } from "@toyart/core";
import { ENVIRONMENT_CHANGE_DELTA_E, ENVIRONMENT_MIN_INTERVAL_S } from "../../environment.ts";
import { channelOffsets } from "../../post/style_vector_reads.ts";

/** Sun direction change that triggers a regeneration, degrees. */
export const ENVIRONMENT_SUN_ANGLE_DEG = 2;

/** Floats in an inputs record: 5 OKLab colours, 2 scalars, the sun direction. */
export const ENVIRONMENT_INPUT_FLOATS = 20;
const COLORS = 5;
const SCALARS_AT = COLORS * 3;
const SUN_AT = SCALARS_AT + 2;
const COS_SUN_ANGLE = Math.cos((ENVIRONMENT_SUN_ANGLE_DEG * Math.PI) / 180);

const OFFSETS = channelOffsets({
  zenith: "sky.zenith",
  horizon: "sky.horizon",
  ground: "sky.ground",
  sunColor: "sky.sun.color",
  fogColor: "fog.color",
  sunEnabled: "sky.sun.enabled",
  sunIntensity: "sky.sun.intensity",
  skyAmount: "fog.skyAmount",
});
const COLOR_OFFSETS: readonly number[] = [
  OFFSETS.zenith,
  OFFSETS.horizon,
  OFFSETS.ground,
  OFFSETS.sunColor,
  OFFSETS.fogColor,
];

/** Fills `out` (ENVIRONMENT_INPUT_FLOATS) from a Style Vector and the sun's world direction. */
export function environmentInputs(
  vector: Readonly<Float64Array>,
  sunDirection: Readonly<Vec3>,
  out: Float64Array,
): Float64Array {
  for (let c = 0; c < COLORS; c++) {
    const at = COLOR_OFFSETS[c];
    out[c * 3] = vector[at];
    out[c * 3 + 1] = vector[at + 1];
    out[c * 3 + 2] = vector[at + 2];
  }
  const enabled = vector[OFFSETS.sunEnabled];
  out[SCALARS_AT] = (enabled <= 0 ? 0 : enabled >= 1 ? 1 : enabled) * vector[OFFSETS.sunIntensity];
  out[SCALARS_AT + 1] = vector[OFFSETS.skyAmount];
  out[SUN_AT] = sunDirection.x;
  out[SUN_AT + 1] = sunDirection.y;
  out[SUN_AT + 2] = sunDirection.z;
  return out;
}

/** True when `a` and `b` differ by more than the thresholds (see the module doc). */
export function environmentInputsMoved(
  a: Readonly<Float64Array>,
  b: Readonly<Float64Array>,
): boolean {
  const limit = ENVIRONMENT_CHANGE_DELTA_E;
  for (let c = 0; c < COLORS; c++) {
    const dl = a[c * 3] - b[c * 3];
    const da = a[c * 3 + 1] - b[c * 3 + 1];
    const db = a[c * 3 + 2] - b[c * 3 + 2];
    if (dl * dl + da * da + db * db > limit * limit) return true;
  }
  if (Math.abs(a[SCALARS_AT] - b[SCALARS_AT]) > limit) return true;
  if (Math.abs(a[SCALARS_AT + 1] - b[SCALARS_AT + 1]) > limit) return true;
  const cos = a[SUN_AT] * b[SUN_AT] + a[SUN_AT + 1] * b[SUN_AT + 1] + a[SUN_AT + 2] * b[SUN_AT + 2];
  return cos < COS_SUN_ANGLE;
}

/** Decides when the environment map regenerates (see the module doc). */
export class EnvironmentTrigger {
  readonly #last = new Float64Array(ENVIRONMENT_INPUT_FLOATS);
  #lastAtS = 0;
  #pending = true;

  /** True until the first regeneration, and after {@link invalidate}. */
  get pending(): boolean {
    return this.#pending;
  }

  /** Regenerate at the next check (start, Quality switch, `renderer.environment.invalidate()`). */
  invalidate(): void {
    this.#pending = true;
  }

  /**
   * Once per drawn Frame: true when the map should regenerate now, in which case `inputs` become
   * the new reference. Allocation-free.
   */
  check(inputs: Readonly<Float64Array>, nowS: number, frozen: boolean): boolean {
    let due = this.#pending;
    if (!due && environmentInputsMoved(inputs, this.#last)) {
      // A clock that went back (a new Level, an unfreeze to an earlier time) counts as elapsed.
      const elapsed = nowS - this.#lastAtS;
      due = frozen || elapsed >= ENVIRONMENT_MIN_INTERVAL_S || elapsed < 0;
    }
    if (!due) return false;
    this.#last.set(inputs);
    this.#lastAtS = nowS;
    this.#pending = false;
    return true;
  }
}
