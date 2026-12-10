/**
 * Network conditions of a `TestRoom` client (M24 §6.1, QA-25): latency, jitter and loss on one
 * client's link, applied both ways by its realtime client's network simulator (the M09 delay line:
 * a lost message stalls for one retransmit and holds every later one; nothing is dropped or
 * reordered, as on a WebSocket).
 *
 * @module
 */

import type { NetworkSimulationSettings } from "@toyart/net";

/** Seeded conditions on one client's link, applied both ways. */
export interface NetworkConditions {
  /** One way, ms; default 0. */
  readonly latencyMs?: number;
  /** Uniform 0..jitter extra per message, ms; default 0. */
  readonly jitterMs?: number;
  /**
   * Percent of messages that stall for a retransmit (`LOSS_RETRANSMIT_MS` = 200); every later
   * message waits behind it, as on a WebSocket. Never dropped, never reordered.
   */
  readonly lossPercent?: number;
  /** Default 0x7e7 (`SIMULATION_SEED`). */
  readonly seed?: number;
}

/** The seed of a link without `seed` (the network simulator's `SIMULATION_SEED`). */
export const DEFAULT_NETWORK_SEED = 0x7e7;

/** The simulator settings of `conditions` (unset values are 0). */
export function simulationSettings(conditions: NetworkConditions): NetworkSimulationSettings {
  return {
    latencyMs: conditions.latencyMs ?? 0,
    jitterMs: conditions.jitterMs ?? 0,
    lossPercent: conditions.lossPercent ?? 0,
  };
}

/** Client `index`'s conditions: its own entry of a list, the one value for all, or none. */
export function conditionsOf(
  network: NetworkConditions | readonly NetworkConditions[] | undefined,
  index: number,
): NetworkConditions {
  if (network === undefined) return {};
  if (isList(network)) return network[index] ?? {};
  return network;
}

function isList(
  network: NetworkConditions | readonly NetworkConditions[],
): network is readonly NetworkConditions[] {
  return Array.isArray(network);
}
