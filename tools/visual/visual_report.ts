/**
 * `apps/sandbox/e2e/out/visual/report.json` (M03 contract §13.4 step 11): what one `visual.e2e.ts`
 * run captured and compared. CI uploads it with the PNGs as the `visual-regression` artifact;
 * `accept_baselines.ts` reads it back.
 *
 * @module
 */

/** How one case ended. */
export type VisualCaseStatus =
  /** expect "match": the comparison passed (and every probe and budget held). */
  | "pass"
  /** The comparison, a probe, a budget or the double capture failed. */
  | "fail"
  /** No baseline for this backend key; the actual PNG was still written. */
  | "missing-baseline"
  /**
   * No baseline for a required backend key (CI), but the case captured the same twice and its
   * budgets and probes held: its actual PNG waits for the Accept visual baselines workflow
   * (ADR 0130). Does not fail the run; the CI Failure Report lists it.
   */
  | "new"
  /** `--local` wrote the actual PNG as the new local baseline. */
  | "baseline-written"
  /** expect "differs": the comparator failed as required (negative control). */
  | "differs-as-expected";

/** The failure text of a case whose two deterministic captures were not byte-identical (U12). */
export const NON_REPEATABLE_FAILURE = "the two deterministic captures differ";
/** The failure text prefix of a case whose page logged errors or TAE2013 (U3). */
export const LOGGED_CODES_FAILURE = "logged ";
/** The failure text of a case measured on a backend key CI does not require. */
export const UNREQUIRED_KEY_FAILURE = "is not one of TOYART_VISUAL_REQUIRE";

/**
 * True when a case's failure says its capture cannot become a baseline: not repeatable, the page
 * logged errors, or a backend key CI does not require. Comparator, probe and budget failures are
 * the intended look changes a baseline update accepts.
 */
export function capturesUnusable(failure: string | null): boolean {
  if (failure === null) return false;
  return failure.includes(NON_REPEATABLE_FAILURE) || failure.includes(UNREQUIRED_KEY_FAILURE) ||
    failure.split("; ").some((part) => part.startsWith(LOGGED_CODES_FAILURE));
}

/** One pixel probe's outcome (checklist_probes.ts). */
export interface VisualProbeReport {
  readonly name: string;
  readonly pass: boolean;
  readonly value: number;
  readonly detail: string;
}

/** One case of the report. */
export interface VisualCaseReport {
  readonly id: string;
  readonly expect: "match" | "differs";
  readonly status: VisualCaseStatus;
  readonly exact: boolean | null;
  readonly diffFraction: number | null;
  readonly maxTileFraction: number | null;
  readonly worstTile: { readonly x: number; readonly y: number } | null;
  readonly meanDeltaE: number | null;
  readonly maxDeltaE: number | null;
  /** First failing rule or reason; null when the case passed. */
  readonly failure: string | null;
  readonly programs: number;
  readonly drawCalls: number;
  readonly probes: readonly VisualProbeReport[];
}

/** report.json. */
export interface VisualReport {
  /** `${backend}-${adapter}-${os}` (§13.3). */
  readonly backendKey: string;
  readonly three: string;
  readonly detailRecipeVersions: Readonly<Record<string, number>>;
  readonly cases: readonly VisualCaseReport[];
}

/** Parse report.json loosely: checks the fields accept_baselines.ts relies on. */
export function parseVisualReport(json: unknown): VisualReport {
  const report = json as Partial<VisualReport> | null;
  if (
    report === null || typeof report !== "object" || typeof report.backendKey !== "string" ||
    !Array.isArray(report.cases)
  ) {
    throw new Error("report.json: expected { backendKey: string, cases: [...] }");
  }
  return report as VisualReport;
}

/** One line per case: id, status and the comparator numbers. */
export function formatReportSummary(report: VisualReport): string {
  const lines = [`backend ${report.backendKey}, three ${report.three}`];
  for (const item of report.cases) {
    const numbers = item.diffFraction === null
      ? ""
      : ` diff ${(item.diffFraction * 100).toFixed(3)} %, worst tile ${
        ((item.maxTileFraction ?? 0) * 100).toFixed(2)
      } %, mean ΔE ${(item.meanDeltaE ?? 0).toFixed(4)}`;
    const failure = item.failure === null ? "" : ` (${item.failure})`;
    lines.push(`  ${item.id}: ${item.status}${failure}${numbers}`);
  }
  return lines.join("\n");
}
