/**
 * The development network simulator (M09 contract §7.6, NET-20). Every message in both directions
 * passes a delay line: `due = max(previousDue, now + latency + uniform(0, jitter) + (lost ?
 * LOSS_RETRANSMIT_MS : 0))`. A "lost" message is delayed, never dropped, and holds back the ones
 * behind it, as a retransmission on an ordered transport does. Random draws come from a
 * `SeededRandom` (seed `SIMULATION_SEED`), so tests are repeatable.
 *
 * Internal module.
 *
 * @module
 */

import { SeededRandom } from "@toyart/core";
import type { NetworkSimulation, NetworkSimulationSettings } from "./realtime_types.ts";

/** Extra delay of a message the simulator marks lost (one retransmission). */
export const LOSS_RETRANSMIT_MS = 200;
/** Seed of the simulator's random draws. */
export const SIMULATION_SEED = 0x7e7;

const NO_SIMULATION: NetworkSimulationSettings = Object.freeze({
  latencyMs: 0,
  jitterMs: 0,
  lossPercent: 0,
});

/** A finite value clamped to `[min, max]`; anything else is `min`. */
function clampSetting(value: number, min: number, max: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;
}

/** The delay a message gets: when it is due and whether it was marked lost. */
export interface SimulatedDelay {
  due: number;
  lost: boolean;
}

/** The NetworkSimulation of a realtime client, plus the delay computation the transport uses. */
export class NetworkSimulator implements NetworkSimulation {
  #settings: NetworkSimulationSettings = NO_SIMULATION;
  #random = new SeededRandom(SIMULATION_SEED);

  constructor(initial?: Partial<NetworkSimulationSettings>) {
    if (initial !== undefined) this.set(initial);
  }

  /** The current settings (all zero without simulation). */
  get settings(): NetworkSimulationSettings {
    return this.#settings;
  }

  /** True when any setting is non-zero. */
  get enabled(): boolean {
    const s = this.#settings;
    return s.latencyMs > 0 || s.jitterMs > 0 || s.lossPercent > 0;
  }

  /**
   * Changes the given settings. Latency and jitter are clamped to 0..60 000 ms, loss to 0..100;
   * non-finite values count as 0.
   */
  set(settings: Partial<NetworkSimulationSettings>): void {
    const next = { ...this.#settings };
    if (settings.latencyMs !== undefined) {
      next.latencyMs = clampSetting(settings.latencyMs, 0, 60_000);
    }
    if (settings.jitterMs !== undefined) next.jitterMs = clampSetting(settings.jitterMs, 0, 60_000);
    if (settings.lossPercent !== undefined) {
      next.lossPercent = clampSetting(settings.lossPercent, 0, 100);
    }
    this.#settings = Object.freeze(next);
  }

  /** Turns the simulation off and restarts the random sequence. */
  reset(): void {
    this.#settings = NO_SIMULATION;
    this.#random = new SeededRandom(SIMULATION_SEED);
  }

  /**
   * When a message sent or received at `now` is due, given the previous message's due time on
   * the same delay line (order is always kept). Writes `out` and returns it.
   */
  delay(now: number, previousDue: number, out: SimulatedDelay): SimulatedDelay {
    let due = now;
    let lost = false;
    if (this.enabled) {
      const s = this.#settings;
      due += s.latencyMs;
      if (s.jitterMs > 0) due += this.#random.float() * s.jitterMs;
      if (s.lossPercent > 0 && this.#random.float() * 100 < s.lossPercent) {
        lost = true;
        due += LOSS_RETRANSMIT_MS;
      }
    }
    out.due = Math.max(previousDue, due);
    out.lost = lost;
    return out;
  }
}
