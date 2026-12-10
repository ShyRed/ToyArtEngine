/**
 * The settle helpers of the e2e tests (QA-24, M24 contract §3.5, ADR 0131): `settlePage()` waits
 * through `__toyart.settle()` until no Work Queue has pending work, and `measureSettled()` runs a
 * measurement between two `pendingWork()` snapshots and fails when work landed during it. Not a
 * test file (no `_test`/`.e2e` suffix).
 *
 * @module
 */

import type { Page } from "playwright";
import type { PendingWork, SettleOptions, SettleReport } from "@toyart/engine"; // also Window.__toyart
import { settleErrors } from "../../../packages/engine/src/work/settle_errors.ts";

/** `__toyart.settle()`; fails with TAE9051 and the report when not settled. */
export async function settlePage(page: Page, options?: SettleOptions): Promise<SettleReport> {
  const report = await page.evaluate(
    // deno-lint-ignore no-window
    (settleOptions) => window.__toyart!.settle(settleOptions),
    options ?? {},
  );
  if (!report.settled) {
    throw settleErrors.notSettled({
      site: "settlePage()",
      waitedMs: report.waitedMs,
      pending: report.pending,
    });
  }
  return report;
}

/** Settles, snapshots `pendingWork()`, runs `measure`, snapshots again; fails with TAE9052
 * naming every queue whose `completed` changed or whose `pending` is not 0. */
export async function measureSettled<T>(
  page: Page,
  label: string,
  measure: () => Promise<T>,
): Promise<T> {
  await settlePage(page);
  const before = await pendingWorkOf(page);
  const result = await measure();
  const after = await pendingWorkOf(page);
  const queues = changedQueues(before, after);
  if (queues.length > 0) throw settleErrors.workDuringMeasurement({ label, queues });
  return result;
}

/** `__toyart.pendingWork()` of the page. */
function pendingWorkOf(page: Page): Promise<PendingWork> {
  // deno-lint-ignore no-window
  return page.evaluate(() => window.__toyart!.pendingWork());
}

/** Queues whose `completed` changed between the snapshots or that are pending in either one. */
export function changedQueues(before: PendingWork, after: PendingWork): string[] {
  const names = new Set([...Object.keys(before.queues), ...Object.keys(after.queues)]);
  return [...names].filter((name) => {
    const was = before.queues[name];
    const is = after.queues[name];
    return was === undefined || is === undefined || was.completed !== is.completed ||
      was.pending !== 0 || is.pending !== 0;
  });
}
