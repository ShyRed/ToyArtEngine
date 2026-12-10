/**
 * When the soak browser's page is ready for its live heap reference (M24 contract §3.5, superseding
 * the M18 §16.3 `whenSettled` + `whenIdle` sequence): the session stops its key holds and the page
 * settles (`__toyart.settle({ timeoutMs })`, every Work Queue idle for two quiet Frames: Chunks
 * built, generated meshes and batches applied, bakes and loads done). A settled Open World still
 * applying its generated content added about 80 MB of live heap on a slow CI runner within 10–25 s
 * (243 → 336 MB), which the growth check then counted as growth; settle waits for that too. When
 * the page does not settle in time the reference is taken anyway and the pending queues are
 * logged.
 *
 * {@link pageReadiness} runs inside the page (`page.evaluate(pageReadiness, timeoutMs)`), so it
 * must not use anything from outside its own body.
 *
 * @module
 */

/** What the page reached within the timeout. */
export type PageReadiness = "ready" | "unsettled";

/**
 * The readiness, the pending count of every busy Work Queue when unsettled, and how the settle
 * went (the `SettleReport`'s `waitedMs`, `rounds` and `waitedFor`), which the soak logs.
 */
export interface PageSettle {
  readonly readiness: PageReadiness;
  readonly pending: Readonly<Record<string, number>>;
  readonly waitedMs: number;
  readonly rounds: number;
  readonly waitedFor: readonly string[];
}

/** A page with nothing to wait for. */
export const READY_AT_ONCE: PageSettle = Object.freeze({
  readiness: "ready",
  pending: Object.freeze({}),
  waitedMs: 0,
  rounds: 0,
  waitedFor: Object.freeze([]),
});

/**
 * Settles the page for up to `timeoutMs` (`__toyart.settle`). A page without `__toyart` has
 * nothing to wait for and is ready.
 */
export async function pageReadiness(timeoutMs: number): Promise<PageSettle> {
  interface Settleable {
    settle?(options: { timeoutMs: number }): Promise<{
      settled: boolean;
      pending: Record<string, number>;
      waitedMs: number;
      rounds: number;
      waitedFor: string[];
    }>;
  }
  const toyart = (globalThis as { __toyart?: Settleable }).__toyart;
  if (toyart?.settle === undefined) {
    return { readiness: "ready", pending: {}, waitedMs: 0, rounds: 0, waitedFor: [] };
  }
  const report = await toyart.settle({ timeoutMs });
  return {
    readiness: report.settled ? "ready" : "unsettled",
    pending: report.pending,
    waitedMs: report.waitedMs,
    rounds: report.rounds,
    waitedFor: report.waitedFor,
  };
}

/**
 * One log line on how the page settled: how long it waited, in how many rounds and for which
 * Work Queues, and what was still pending when it did not settle.
 */
export function describeSettle(settle: PageSettle): string {
  const waited = `${(settle.waitedMs / 1000).toFixed(1)} s, ${settle.rounds} round${
    settle.rounds === 1 ? "" : "s"
  }, waited for ${settle.waitedFor.length > 0 ? settle.waitedFor.join(", ") : "nothing"}`;
  return settle.readiness === "ready"
    ? `settled after ${waited}`
    : `not settled after ${waited}; pending ${JSON.stringify(settle.pending)}`;
}
