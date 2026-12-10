/**
 * `__toyart.loadReport()` (PERF-13, M22 contract §18): the page's First Playable Set, the
 * same-origin resources it fetched before its first playable Frame plus the document, as paths.
 * `tools/perf/download_budget.ts` measures those paths against the build's `dist/` (the demo
 * smoke e2e and `template:smoke --mode run`).
 *
 * The paths come from the Resource Timing entries (`performance.getEntriesByType("resource")`)
 * whose `startTime` is before `__toyart.state().firstPlayableMs` (both on the page's
 * `performance.now()` clock). A browser Game with automation raises the entry buffer at start
 * ({@link RESOURCE_TIMING_BUFFER_SIZE}), so a load of more than the default 250 resources is
 * counted whole. Cross-origin, `data:` and `blob:` URLs are left out; a path is listed once, in
 * fetch order, without its query and hash.
 *
 * Internal module (loaded with the automation entry only).
 *
 * @module
 */

/** The page load report: null before the first playable Frame and in headless Games. */
export interface PageLoadReport {
  /** ms from navigation start to the first playable Frame. */
  readonly firstPlayableMs: number;
  /** The document's path first, then every same-origin resource fetched before that Frame. */
  readonly resources: readonly string[];
}

/** The Resource Timing buffer a browser Game with automation asks for (the default is 250). */
export const RESOURCE_TIMING_BUFFER_SIZE = 5000;

/** What {@link firstPlayableResources} reads of one Resource Timing entry. */
export interface ResourceEntry {
  readonly name: string;
  readonly startTime: number;
}

/**
 * The First Playable Set as paths: `documentUrl`'s path, then the path of each entry that started
 * before `firstPlayableMs` and has `documentUrl`'s origin (see the module doc).
 */
export function firstPlayableResources(
  entries: readonly ResourceEntry[],
  firstPlayableMs: number,
  documentUrl: string,
): string[] {
  const page = new URL(documentUrl);
  const paths = [page.pathname];
  const seen = new Set(paths);
  for (const entry of entries) {
    if (!(entry.startTime < firstPlayableMs)) continue;
    let url: URL;
    try {
      url = new URL(entry.name, page);
    } catch {
      continue;
    }
    if (url.origin !== page.origin || seen.has(url.pathname)) continue;
    seen.add(url.pathname);
    paths.push(url.pathname);
  }
  return paths;
}

/** The page clock and location {@link pageLoadReport} reads (the browser's globals by default). */
export interface PageTimingSource {
  readonly location?: { readonly href: string };
  readonly performance?: {
    getEntriesByType?(type: string): readonly ResourceEntry[];
  };
}

/**
 * The report of the page `source` describes, given the first playable Frame (`null` before it):
 * null without a location or before that Frame.
 */
export function pageLoadReport(
  firstPlayableMs: number | null,
  source: PageTimingSource = globalThis as PageTimingSource,
): PageLoadReport | null {
  const href = source.location?.href;
  if (firstPlayableMs === null || href === undefined) return null;
  const entries = source.performance?.getEntriesByType?.("resource") ?? [];
  return {
    firstPlayableMs: Math.round(firstPlayableMs),
    resources: firstPlayableResources(entries, firstPlayableMs, href),
  };
}
