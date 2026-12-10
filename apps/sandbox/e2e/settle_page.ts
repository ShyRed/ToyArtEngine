/**
 * The settle helpers of the e2e tests (QA-24, M24 contract §3.5, ADR 0131):
 *
 * - `settlePage()` waits through `__toyart.settle()` until no Work Queue has pending work, and logs
 *   the Settle Report of a wait of {@link SLOW_SETTLE_LOG_MS} or more; without a `timeoutMs` it
 *   waits up to {@link E2E_SETTLE_TIMEOUT_MS}, a hang guard, not a speed check (ADR 0136);
 * - `measureUnchanged()` runs a measurement between two `pendingWork()` snapshots and fails when
 *   work was pending or landed during it. It does not wait: the caller settles once after each
 *   change of the page (open, `step`, Quality switch) and then measures as often as it likes;
 * - `measureSettled()` is `settlePage()` followed by `measureUnchanged()`, for a measurement that
 *   does not follow a settle.
 *
 * A settle costs at least two worked Frames, which take seconds each at `ultra` on SwiftShader, so
 * a measurement right after a settle uses `measureUnchanged()` rather than settling again (M24 §3.5
 * implementation note (CI)). Not a test file (no `_test`/`.e2e` suffix).
 *
 * @module
 */

import type { Page } from "playwright";
import type { PendingWork, SettleOptions, SettleReport } from "@toyart/engine"; // also Window.__toyart
import { settleErrors } from "../../../packages/engine/src/work/settle_errors.ts";

/** A settle that waited this long or longer is logged with its report, ms. */
export const SLOW_SETTLE_LOG_MS = 5_000;

/**
 * The settle limit of {@link settlePage} when the caller gives none, ms: five times the engine's
 * 60 s default. A settle on a slow SwiftShader runner took up to a minute (a frame-budget page's
 * Texture Bakes), so the limit only catches work that never finishes (ADR 0136).
 */
export const E2E_SETTLE_TIMEOUT_MS = 300_000;

/** The settle options of {@link settlePage}: the caller's, with {@link E2E_SETTLE_TIMEOUT_MS} by default. */
export function e2eSettleOptions(options?: SettleOptions): SettleOptions {
  return { ...options, timeoutMs: options?.timeoutMs ?? E2E_SETTLE_TIMEOUT_MS };
}

/** `__toyart.settle()`; fails with TAE9051 and the report when not settled. */
export async function settlePage(page: Page, options?: SettleOptions): Promise<SettleReport> {
  const report = await page.evaluate(
    // deno-lint-ignore no-window
    (settleOptions) => window.__toyart!.settle(settleOptions),
    e2eSettleOptions(options),
  );
  if (!report.settled) {
    throw settleErrors.notSettled({
      site: "settlePage()",
      waitedMs: report.waitedMs,
      pending: report.pending,
    });
  }
  const line = slowSettleLine(report);
  if (line !== null) console.log(line);
  return report;
}

/**
 * Settles ({@link settlePage}), then {@link measureUnchanged}: for a measurement that does not
 * follow a settle (a Screen after a click, a page without a settle of its own).
 */
export async function measureSettled<T>(
  page: Page,
  label: string,
  measure: () => Promise<T>,
): Promise<T> {
  await settlePage(page);
  return await measureUnchanged(page, label, measure);
}

/**
 * Snapshots `pendingWork()`, runs `measure`, snapshots again; fails with TAE9052 naming every
 * queue whose `completed` changed or whose `pending` is not 0. Does not wait: settle the page
 * after its last change first, or a queue pending at the start fails the measurement.
 */
export function measureUnchanged<T>(
  page: Page,
  label: string,
  measure: () => Promise<T>,
): Promise<T> {
  return measureBetweenSnapshots(() => pendingWorkOf(page), label, measure);
}

/**
 * {@link measureUnchanged} with its snapshot source passed in: `snapshot()`, `measure()`,
 * `snapshot()`, then TAE9052 naming the {@link changedQueues}, else the measurement's result.
 */
export async function measureBetweenSnapshots<T>(
  snapshot: () => Promise<PendingWork>,
  label: string,
  measure: () => Promise<T>,
): Promise<T> {
  const before = await snapshot();
  const result = await measure();
  const after = await snapshot();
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

/**
 * The log line of a settled report that waited {@link SLOW_SETTLE_LOG_MS} or more ("settle: 12.3
 * s, 2 rounds, waited for texture-bakes, impostor-bakes"), else null.
 */
export function slowSettleLine(report: SettleReport): string | null {
  if (report.waitedMs < SLOW_SETTLE_LOG_MS) return null;
  const rounds = `${report.rounds} round${report.rounds === 1 ? "" : "s"}`;
  const waitedFor = report.waitedFor.length > 0 ? report.waitedFor.join(", ") : "nothing";
  return `settle: ${(report.waitedMs / 1000).toFixed(1)} s, ${rounds}, waited for ${waitedFor}`;
}
