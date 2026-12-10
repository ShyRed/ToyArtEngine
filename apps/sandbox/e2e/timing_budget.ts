/**
 * Timing budgets of the e2e tests: wall-clock limits in ms (first playable Frame, long tasks, beat
 * lateness, delivery latency, ...) that a noisy, CPU-starved CI runner (Chromium on SwiftShader)
 * can miss without anything being wrong. They are reported, never failing, on every CI run, the
 * nightly one included (ADR 0136); the nightly Timing History keeps their trend:
 *
 * - `TOYART_E2E_TIMING`: `report` (also unset or empty) never throws and warns when a budget is
 *   over; `enforce` throws when it is exceeded, like the assert each call replaced (an explicit
 *   opt-in, for a run on known hardware such as a real GPU). Both append one JSON line per budget
 *   to `timing.jsonl` in the report folder (the nightly Timing History reads it).
 * - `TOYART_E2E_REPORT_DIR` (default `apps/sandbox/e2e/out/report/`): the report folder, shared
 *   with the e2e run report. The CI failure report (`tools/ci/`) reads `timing.jsonl` from it.
 * - `TOYART_E2E_SHARD`: the CI shard, written into every line (`null` when unset).
 *
 * A test asserts the deterministic part of a check itself (a counter, a revision, a Tick) and
 * passes only the measured time here. Not a test file (no `_test`/`.e2e` suffix).
 *
 * @module
 */

import { e2eReportDir, e2eShard } from "./report_dir.ts";

/** Whether an exceeded timing budget fails the test (`enforce`) or is only recorded (`report`). */
export type TimingMode = "enforce" | "report";

/** One wall-clock budget: what was measured against which limit. */
export interface TimingBudget {
  /** What was timed, e.g. `"PERF-03 first playable Frame"`; names the budget in every message. */
  readonly name: string;
  /** The measured time, ms. A non-finite value counts as over the limit. */
  readonly measuredMs: number;
  /** The largest time that still passes, ms (inclusive). */
  readonly limitMs: number;
  /** Context for the message and the report line (how the limit was formed, diagnostics). */
  readonly detail?: string;
}

/** One line of `timing.jsonl` (both modes), in this key order. */
export interface TimingRecord {
  readonly name: string;
  readonly measuredMs: number;
  readonly limitMs: number;
  /** True when `measuredMs` exceeded `limitMs` (or was not a finite number). */
  readonly over: boolean;
  readonly detail: string | null;
  /** `TOYART_E2E_SHARD`, or null when unset or empty. */
  readonly shard: string | null;
}

/** Options of {@link checkTimingBudget}, for tests; the defaults come from the environment. */
export interface TimingBudgetOptions {
  /** The mode; defaults to {@link timingMode} of `TOYART_E2E_TIMING`. */
  readonly mode?: TimingMode;
  /** The report folder (a file path); defaults to {@link timingReportDir}. */
  readonly reportDir?: string;
  /** The shard written into report lines; defaults to `TOYART_E2E_SHARD`. */
  readonly shard?: string | null;
}

/** The report file's name inside the report folder. */
export const TIMING_REPORT_FILE = "timing.jsonl";

/**
 * The mode of `value` (default: `TOYART_E2E_TIMING`): unset, empty or `report` is report mode
 * (ADR 0136); `enforce` is enforce mode. Throws on anything else, so a typo cannot silently pick
 * one.
 */
export function timingMode(
  value: string | undefined = Deno.env.get("TOYART_E2E_TIMING"),
): TimingMode {
  const mode = (value ?? "").trim();
  if (mode === "" || mode === "report") return "report";
  if (mode === "enforce") return "enforce";
  throw new Error(`TOYART_E2E_TIMING="${value}" must be "enforce", "report" or unset`);
}

/** The report folder: `TOYART_E2E_REPORT_DIR` without a trailing slash, else the default. */
export function timingReportDir(): string {
  return e2eReportDir();
}

/** Whether `measuredMs` exceeds `limitMs`; NaN or a missing measurement counts as over. */
function isOver(budget: TimingBudget): boolean {
  return !(Number.isFinite(budget.measuredMs) && budget.measuredMs <= budget.limitMs);
}

/** `"<name>: <measured> ms > <limit> ms (<detail>)"`. */
function overMessage(budget: TimingBudget): string {
  const detail = budget.detail === undefined ? "" : ` (${budget.detail})`;
  return `${budget.name}: ${budget.measuredMs} ms > ${budget.limitMs} ms${detail}`;
}

/**
 * Checks one wall-clock budget. Both modes append a {@link TimingRecord} line to `timing.jsonl`
 * in the report folder (creating the folder). Enforce mode then throws an Error naming the
 * budget, the measured time and the limit when `measuredMs > limitMs`; report mode never throws
 * and logs a `console.warn` when the budget is over.
 */
export function checkTimingBudget(budget: TimingBudget, options: TimingBudgetOptions = {}): void {
  const over = isOver(budget);
  const mode = options.mode ?? timingMode();
  const record: TimingRecord = {
    name: budget.name,
    measuredMs: budget.measuredMs,
    limitMs: budget.limitMs,
    over,
    detail: budget.detail ?? null,
    shard: options.shard !== undefined ? options.shard : e2eShard(),
  };
  const dir = options.reportDir ?? timingReportDir();
  Deno.mkdirSync(dir, { recursive: true });
  Deno.writeTextFileSync(`${dir}/${TIMING_REPORT_FILE}`, `${JSON.stringify(record)}\n`, {
    append: true,
  });
  if (mode === "enforce") {
    if (over) throw new Error(overMessage(budget));
    return;
  }
  if (over) console.warn(`timing budget over (reported, not enforced): ${overMessage(budget)}`);
}
