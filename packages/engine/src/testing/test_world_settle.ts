/**
 * `TestWorld.settle()` (QA-24, M24 contract §3.6): a headless Game has no running loop, so each
 * quiet Frame of `game.work.settle()` is one Tick the Test World steps itself, followed by one task
 * for promises and timers to run. At most `maxTicks` Ticks; when the engine does not settle (that
 * limit or the timeout came first) it fails with TAE9051 naming the pending Work Queues.
 *
 * Internal module.
 *
 * @module
 */

import {
  type SettleOptions,
  type SettleReport,
  type WorkQueues,
  workQueuesSeams,
} from "@toyart/core";
import { settleErrors } from "../work/settle_errors.ts";

/** `maxTicks` default of `TestWorld.settle()` (M24 §3.6). */
export const TEST_WORLD_SETTLE_MAX_TICKS = 600;

/** Options of `TestWorld.settle()`. */
export type TestWorldSettleOptions = SettleOptions & { readonly maxTicks?: number };

/** Settles `work`, stepping one Tick (`step`) per quiet Frame; TAE9051 when it does not settle. */
export async function settleTestWorld(
  work: WorkQueues,
  step: () => void,
  options: TestWorldSettleOptions = {},
): Promise<SettleReport> {
  const { maxTicks = TEST_WORLD_SETTLE_MAX_TICKS, ...settleOptions } = options;
  let ticks = 0;
  const report = await workQueuesSeams(work).settleWith(settleOptions, async () => {
    if (ticks >= maxTicks) throw new Error(`TestWorld.settle() stepped ${maxTicks} Ticks`);
    ticks++;
    step();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  if (!report.settled) {
    throw settleErrors.notSettled({
      site: `TestWorld.settle() (${ticks} Ticks stepped)`,
      waitedMs: report.waitedMs,
      pending: report.pending,
    });
  }
  return report;
}
