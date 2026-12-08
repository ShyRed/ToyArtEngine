/**
 * The desync rounds of a soak (M18 contract §16.3): every 10 s, {@link DESYNC_PAIRS} seeded bot
 * pairs (A, B). A's latest Snapshot position of B is compared with the positions B sent around
 * that server time; a relayed position must be one B sent, so anything farther than the tolerance
 * is a desync.
 *
 * @module
 */

import { SeededRandom } from "@toyart/core";
import type { SoakBot } from "./bot.ts";
import type { DesyncObservation } from "./soak_report.ts";

/** Seeded bot pairs compared per round (§16.3). */
export const DESYNC_PAIRS = 8;

/** What a round reads of a bot. */
export type DesyncBot = Pick<SoakBot, "playerNetId" | "seenOf" | "nearestSent" | "index">;

/** One round: the same `seed` and `round` pick the same pairs; A ≠ B in every pair. */
export function compareBotPairs(
  bots: readonly DesyncBot[],
  seed: number,
  round: number,
  atS: number,
): DesyncObservation[] {
  if (bots.length < 2) return [];
  const random = new SeededRandom(seed).derive("desync", round);
  const observations: DesyncObservation[] = [];
  for (let pair = 0; pair < DESYNC_PAIRS; pair++) {
    const a = random.int(0, bots.length - 1);
    let b = random.int(0, bots.length - 2);
    if (b >= a) b++;
    const observer = bots[a];
    const observed = bots[b];
    const seen = observer.seenOf(observed.playerNetId);
    const distanceM = seen === undefined ? null : observed.nearestSent(seen, seen.serverTimeMs);
    observations.push({ atS, observer: observer.index, observed: observed.index, distanceM });
  }
  return observations;
}
