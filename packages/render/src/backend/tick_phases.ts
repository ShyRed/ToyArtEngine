/**
 * Phases of the time-driven style effects, integrated per Tick (M03 contract §6.3, §7.5): the
 * cloud scroll (`sky.clouds.speed`, noise units per second) and each Material Family's emissive
 * pulse (`1 / emissive.pulsePeriodS` cycles per second).
 *
 * A graph that multiplied Tick time by a transitioned rate (`tickTime · speed`) would jump by
 * `tickTime · Δspeed` while a style transition moves the rate; integrating `rate · fixedDelta`
 * once per Tick keeps the phase continuous. While a rate stays constant the phase equals
 * `rate · tickTime` exactly (the start value is `rate · tickTime`), so captures and baselines match
 * the closed form (pulse phases drop whole cycles, which the sine ignores). Frames interpolate
 * between the last two Ticks by `alpha` like every other value (Frame time
 * `(tick − 1 + alpha) · fixedDelta`) into {@link TickPhases.frame}, which the sky and the toy
 * materials read. Tick-driven, hence deterministic (U6). Since M21 (§16) a frozen render clock
 * writes the closed form at the frozen time instead ({@link TickPhases.writeAt}).
 *
 * Pure and allocation-free per call (phases travel in arrays, never as returned doubles: U11).
 *
 * @module
 */

import { MATERIAL_FAMILIES, type MaterialFamilyId, styleChannel } from "@toyart/style";
import { FAMILY_PARAM_INDEX, familyChannelOffsets } from "../materials/family_params.ts";

/** Shortest emissive pulse period the phase divides by (seconds), as the graph used to clamp. */
const MIN_PULSE_PERIOD_S = 0.001;
const CLOUD_SPEED = styleChannel("sky.clouds.speed");
/** Phase slot of the cloud scroll in {@link TickPhases.frame}. */
export const CLOUD_PHASE_SLOT = 0;
/** Slot 0 is the cloud scroll; slot 1 + i is MATERIAL_FAMILIES[i]'s pulse. */
const SLOT_COUNT = 1 + MATERIAL_FAMILIES.length;
const PULSE_PERIOD_OFFSETS = Int32Array.from(
  MATERIAL_FAMILIES,
  (family) => familyChannelOffsets(family)[FAMILY_PARAM_INDEX.emissivePulsePeriodS],
);
const FAMILY_SLOT = new Map<MaterialFamilyId, number>(
  MATERIAL_FAMILIES.map((family, index) => [family, 1 + index]),
);

/** The slot of a Material Family's emissive pulse phase (cycles) in {@link TickPhases.frame}. */
export function pulsePhaseSlot(family: MaterialFamilyId): number {
  return FAMILY_SLOT.get(family) ?? 1;
}

/** The integrated phases of one backend (see the module doc). */
export class TickPhases {
  /** The phases of the Frame last written by {@link writeFrame} (slots: see the module doc). */
  readonly frame = new Float64Array(SLOT_COUNT);
  readonly #previous = new Float64Array(SLOT_COUNT);
  readonly #current = new Float64Array(SLOT_COUNT);
  #tick = -1;

  /**
   * `render.snapshot` after Tick `tick` (and once at start): advances every phase by its rate in
   * this Tick's Style Vector (a repeated Tick is ignored). The first call and a Tick counter that
   * went back (a reset) restart from the closed form `rate · tick · fixedDelta`.
   */
  advance(vector: Readonly<Float64Array>, tick: number, fixedDelta: number): void {
    if (tick === this.#tick) return;
    const restart = this.#tick < 0 || tick < this.#tick;
    const ticks = tick - this.#tick;
    this.#tick = tick;
    const previous = this.#previous;
    const current = this.#current;
    for (let slot = 0; slot < SLOT_COUNT; slot++) {
      // Inline (a double returned from a non-inlined call would be boxed, U11).
      const rate = slot === CLOUD_PHASE_SLOT
        ? vector[CLOUD_SPEED]
        : 1 / Math.max(vector[PULSE_PERIOD_OFFSETS[slot - 1]], MIN_PULSE_PERIOD_S);
      if (restart) {
        current[slot] = rate * tick * fixedDelta;
        previous[slot] = rate * Math.max(tick - 1, 0) * fixedDelta;
      } else {
        // Ticks the backend did not see (none in a running loop) advance at this Tick's rate.
        current[slot] += rate * ticks * fixedDelta;
        previous[slot] = current[slot] - rate * fixedDelta;
      }
      if (slot !== CLOUD_PHASE_SLOT) {
        const whole = Math.floor(previous[slot]);
        previous[slot] -= whole;
        current[slot] -= whole;
      }
    }
  }

  /**
   * M21 §16 (frozen render time): the closed form `rate · seconds` of every phase at this Style
   * Vector's rates (pulse phases drop whole cycles), so a frozen capture does not depend on how
   * many Ticks ran before it.
   */
  writeAt(vector: Readonly<Float64Array>, seconds: number): void {
    const frame = this.frame;
    for (let slot = 0; slot < SLOT_COUNT; slot++) {
      const rate = slot === CLOUD_PHASE_SLOT
        ? vector[CLOUD_SPEED]
        : 1 / Math.max(vector[PULSE_PERIOD_OFFSETS[slot - 1]], MIN_PULSE_PERIOD_S);
      const phase = rate * seconds;
      frame[slot] = slot === CLOUD_PHASE_SLOT ? phase : phase - Math.floor(phase);
    }
  }

  /** `render.style`: the phases of the Frame at `alpha` (0..1 between the last two Ticks). */
  writeFrame(alpha: number): void {
    const frame = this.frame;
    for (let slot = 0; slot < SLOT_COUNT; slot++) {
      const previous = this.#previous[slot];
      frame[slot] = previous + (this.#current[slot] - previous) * alpha;
    }
  }
}
