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

/** The readiness and, when unsettled, the pending count of every busy Work Queue. */
export interface PageSettle {
  readonly readiness: PageReadiness;
  readonly pending: Readonly<Record<string, number>>;
}

/**
 * Settles the page for up to `timeoutMs` (`__toyart.settle`). A page without `__toyart` has
 * nothing to wait for and is ready.
 */
export async function pageReadiness(timeoutMs: number): Promise<PageSettle> {
  interface Settleable {
    settle?(options: { timeoutMs: number }): Promise<{
      settled: boolean;
      pending: Record<string, number>;
    }>;
  }
  const toyart = (globalThis as { __toyart?: Settleable }).__toyart;
  if (toyart?.settle === undefined) return { readiness: "ready", pending: {} };
  const report = await toyart.settle({ timeoutMs });
  return { readiness: report.settled ? "ready" : "unsettled", pending: report.pending };
}
