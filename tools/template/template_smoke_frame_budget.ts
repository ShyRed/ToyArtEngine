/**
 * The `frame-budget` step of `template:smoke --mode run` (PERF-01, M23 contract §3.2): a Starter
 * Template's start Level stays within the Budget File's frame limits, measured like the sandbox's
 * `frame_budget.e2e.ts` cases. The base template is not part of the workload and skips the step
 * (`startersOnly` in `template_smoke_arguments.ts`).
 *
 * 1. With the Game server running (`dotnet run`, Development, which also serves the client), SwiftShader
 *    Chromium opens `/?automation=1&renderer=webgl2&quality=<q>&level=<start>` for `q` = `low`,
 *    then `high`, one page each (1280 × 720, like the sandbox cases).
 * 2. `__toyart.settle()`, which since §3.3 also waits for the Room's content (the `room-content`
 *    Work Queue: the first Snapshot and, in the open-world starter, the simulate ring's Critical
 *    Data); not settled is TAE9051.
 * 3. Five samples of `__toyart.renderInfo()` three worked Frames apart, inside `measureUnchanged`
 *    semantics: a Work Queue that is pending or completes work between the first and the last
 *    sample is TAE9052. Every sample's passes sum to its totals (I3) and no shadow map draws an
 *    outline hull (§5.1).
 * 4. The peaks are checked against `limits.frame.mobileLow` (`low`) and `limits.frame.desktopHigh`
 *    (`high`), draw calls and triangles. Both cases are measured and written to
 *    `frame-budget-<template>.json` in `TOYART_TEMPLATE_REPORT_DIR` (the `template` CI job uploads
 *    it with the download report); then the first breach fails the step with TAE9733, naming the
 *    case and its largest pass.
 *
 * The whole step, the Game server's start included, has {@link FRAME_BUDGET_STEP_MS}.
 *
 * @module
 */

import type { PendingWork, SettleReport } from "@toyart/engine"; // also Window.__toyart
import { renderPassEntries } from "../../packages/engine/src/profiling/render_pass_entries.ts";
import { settleErrors } from "../../packages/engine/src/work/settle_errors.ts";
import { SWIFTSHADER_FLAGS } from "../../apps/sandbox/e2e/browser_flags.ts";
import {
  type FrameBudgetPassRecord,
  frameBudgetPassRecord,
  type FramePeak,
  type FrameSample,
  passBreakdown,
  passSumError,
  peakSample,
  shadowOutlineError,
} from "../../apps/sandbox/e2e/frame_budget_passes.ts";
import { measureBetweenSnapshots } from "../../apps/sandbox/e2e/settle_page.ts";
import type { PerfBudgets } from "../perf/budgets.ts";
import { type ToolchainError, toolchainErrors } from "../toolchain/toolchain_errors.ts";
import { timeoutWithin } from "./smoke_output.ts";

/** The step's deadline, ms (TUNED, M23 §3.2): the Game server's start and both cases. */
export const FRAME_BUDGET_STEP_MS = 240_000;

/** The Qualities measured, in order (`low` first: its smaller load warms the Generation Cache). */
export const FRAME_BUDGET_QUALITIES = ["low", "high"] as const;

/** A measured Quality. */
export type FrameBudgetQuality = typeof FRAME_BUDGET_QUALITIES[number];

/** Samples per case and worked Frames between two samples (as `frame_budget.e2e.ts`). */
const SAMPLES = 5;
const FRAMES_BETWEEN_SAMPLES = 3;

/** The page size of a case (as the sandbox frame budget cases). */
const VIEWPORT = { width: 1280, height: 720 } as const;

/**
 * The start Level of each Starter Template (`startLevel` in its `client/toyart.project.ts`;
 * `template_smoke_frame_budget_test.ts` reads the files).
 */
export const STARTER_START_LEVELS: Readonly<Record<string, string>> = {
  "toyart-sidescroller": "level.meadow-1",
  "toyart-topdown": "level.garden",
  "toyart-openworld": "level.meadow",
};

/** The URL of one case: the Game's start Level at `quality` on WebGL2 with automation. */
export function frameBudgetPageUrl(
  origin: string,
  startLevel: string,
  quality: FrameBudgetQuality,
): string {
  const level = encodeURIComponent(startLevel);
  return `${
    origin.replace(/\/+$/, "")
  }/?automation=1&renderer=webgl2&quality=${quality}&level=${level}`;
}

/** `<reportDir>/frame-budget-<template>.json`, or null without a report folder. */
export function frameBudgetReportPath(template: string, reportDir: string | null): string | null {
  if (reportDir === null || reportDir === "") return null;
  return `${reportDir.replace(/[\/\\]+$/, "")}/frame-budget-${template}.json`;
}

/** The limits of a Quality: `desktopHigh` at `high`, `mobileLow` at `low`. */
function limitsOf(budgets: PerfBudgets, quality: FrameBudgetQuality) {
  return quality === "high" ? budgets.limits.frame.desktopHigh : budgets.limits.frame.mobileLow;
}

/**
 * TAE9733 for a record over its Quality's limits (draw calls first, then triangles), naming the
 * largest pass of the peak sample it is about; null within the limits.
 */
export function frameBudgetBreach(
  template: string,
  record: FrameBudgetPassRecord,
  budgets: PerfBudgets,
): ToolchainError | null {
  const limits = limitsOf(budgets, record.quality);
  const testCase = `${record.level} at ${record.quality}`;
  if (record.drawCalls > limits.drawCalls) {
    const [largest] = renderPassEntries(record.passes);
    return toolchainErrors.starterOverFrameBudget({
      template,
      testCase,
      drawCalls: record.drawCalls,
      limit: limits.drawCalls,
      largestPass: largest?.name ?? "none",
      largestPassDraws: largest?.drawCalls ?? 0,
    });
  }
  const trianglePeak = record.trianglePeak;
  if (trianglePeak.triangles > limits.triangles) {
    const entries = renderPassEntries(trianglePeak.passes)
      .sort((a, b) => b.triangles - a.triangles);
    const [largest] = entries;
    return toolchainErrors.starterOverFrameBudget({
      template,
      testCase,
      drawCalls: trianglePeak.triangles,
      limit: limits.triangles,
      largestPass: largest?.name ?? "none",
      largestPassDraws: largest?.triangles ?? 0,
      measure: "triangles",
    });
  }
  return null;
}

/** What the step reads of one open page (a Playwright page; tests pass stubs). */
export interface FrameBudgetProbe {
  /** `__toyart.settle({ timeoutMs })`. */
  settle(timeoutMs: number): Promise<SettleReport>;
  /** `__toyart.pendingWork()`. */
  pendingWork(): Promise<PendingWork>;
  /** Waits until `frames` more worked Frames ran. */
  waitFrames(frames: number): Promise<void>;
  /** `__toyart.renderInfo()`: draw calls, triangles and the Render Pass Report. */
  sample(): Promise<FrameSample>;
}

/** One opened case page. */
export interface FrameBudgetPage {
  readonly probe: FrameBudgetProbe;
  close(): Promise<void>;
}

/** Opens `url` and resolves once `__toyart.state().ready`, at the latest by `deadline`. */
export type OpenFrameBudgetPage = (url: string, deadline: number) => Promise<FrameBudgetPage>;

/**
 * Settles the page (TAE9051 when it does not settle by `deadline`), then takes the samples inside
 * `measureUnchanged` semantics (TAE9052); each sample passes the I3 sum and the outline check.
 */
export async function measureFrameBudgetCase(
  probe: FrameBudgetProbe,
  label: string,
  deadline: number,
  now: () => number = Date.now,
): Promise<FramePeak> {
  const report = await probe.settle(Math.max(1, deadline - now()));
  if (!report.settled) {
    throw settleErrors.notSettled({
      site: `template:smoke frame-budget ${label}`,
      waitedMs: report.waitedMs,
      pending: report.pending,
    });
  }
  return await measureBetweenSnapshots(() => probe.pendingWork(), label, async () => {
    const samples: FrameSample[] = [];
    for (let i = 0; i < SAMPLES; i++) {
      await probe.waitFrames(FRAMES_BETWEEN_SAMPLES);
      const sample = await probe.sample();
      const problem = passSumError(sample) ?? shadowOutlineError(sample);
      if (problem !== null) throw new Error(`${label}: ${problem}`);
      samples.push(sample);
    }
    return peakSample(samples);
  });
}

/** Options of {@link checkTemplateFrameBudget} (M23 §3.2). */
export interface TemplateFrameBudgetOptions {
  readonly template: string;
  /** The running Game server, e.g. `http://127.0.0.1:5123`. */
  readonly origin: string;
  readonly startLevel: string;
  readonly budgets: PerfBudgets;
  /** `TOYART_TEMPLATE_REPORT_DIR`, or null: no report file. */
  readonly reportDir: string | null;
  /** `Date.now()` by which every case must be done. */
  readonly deadline: number;
}

/**
 * The step's cases with `open` as the page source: measures `low` and `high`, writes the report
 * after each case, then throws the first TAE9733. Returns the records.
 */
export async function runTemplateFrameBudget(
  options: TemplateFrameBudgetOptions,
  open: OpenFrameBudgetPage,
): Promise<readonly FrameBudgetPassRecord[]> {
  const records: FrameBudgetPassRecord[] = [];
  const reportPath = frameBudgetReportPath(options.template, options.reportDir);
  for (const quality of FRAME_BUDGET_QUALITIES) {
    const label = `${options.template} ${options.startLevel} ${quality}`;
    const page = await open(
      frameBudgetPageUrl(options.origin, options.startLevel, quality),
      options.deadline,
    );
    try {
      const peak = await measureFrameBudgetCase(page.probe, label, options.deadline);
      const record = frameBudgetPassRecord(options.startLevel, quality, peak, options.template);
      records.push(record);
      console.log(
        `template:smoke: ${label}: ${record.drawCalls} draw calls, ${record.triangles} ` +
          `triangles (${passBreakdown(record.passes)})`,
      );
      if (reportPath !== null) await writeReport(reportPath, options, records);
    } finally {
      await page.close();
    }
  }
  for (const record of records) {
    const breach = frameBudgetBreach(options.template, record, options.budgets);
    if (breach !== null) throw breach;
  }
  return records;
}

/** Writes `frame-budget-<template>.json`: the template, its start Level and the records so far. */
async function writeReport(
  path: string,
  options: TemplateFrameBudgetOptions,
  records: readonly FrameBudgetPassRecord[],
): Promise<void> {
  await Deno.mkdir(path.slice(0, path.lastIndexOf("/")), { recursive: true });
  const file = { template: options.template, startLevel: options.startLevel, cases: records };
  await Deno.writeTextFile(path, `${JSON.stringify(file, null, 2)}\n`);
}

/** The `frame-budget` step of `template:smoke` (M23 §3.2), in SwiftShader Chromium. */
export async function checkTemplateFrameBudget(
  options: TemplateFrameBudgetOptions,
): Promise<readonly FrameBudgetPassRecord[]> {
  // Loaded here, not at the top: Playwright reads the home folder when imported, which the unit
  // tests of this module (run without --allow-sys) must not need.
  const { chromium } = await import("playwright");
  const chrome = await chromium.launch({ args: [...SWIFTSHADER_FLAGS] });
  try {
    return await runTemplateFrameBudget(options, async (url, deadline) => {
      const context = await chrome.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
      const page = await context.newPage();
      page.setDefaultTimeout(timeoutWithin(deadline, Date.now(), FRAME_BUDGET_STEP_MS));
      await page.goto(url);
      await page.waitForFunction(
        // deno-lint-ignore no-window
        () => window.__toyart?.state().ready === true,
        undefined,
        { polling: 250 },
      );
      const probe: FrameBudgetProbe = {
        settle: (timeoutMs) =>
          // deno-lint-ignore no-window
          page.evaluate((ms) => window.__toyart!.settle({ timeoutMs: ms }), timeoutMs),
        // deno-lint-ignore no-window
        pendingWork: () => page.evaluate(() => window.__toyart!.pendingWork()),
        async waitFrames(frames) {
          // deno-lint-ignore no-window
          const start = await page.evaluate(() => window.__toyart!.state().frame);
          await page.waitForFunction(
            // deno-lint-ignore no-window
            (target) => window.__toyart!.state().frame >= target,
            start + frames,
          );
        },
        sample: () =>
          page.evaluate(() => {
            // deno-lint-ignore no-window
            const info = window.__toyart!.renderInfo();
            return { drawCalls: info.drawCalls, triangles: info.triangles, passes: info.passes };
          }),
      };
      return { probe, close: () => context.close() };
    });
  } finally {
    await chrome.close();
  }
}
