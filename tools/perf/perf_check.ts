/**
 * `deno task perf:check` and `deno task perf:accept` (PERF-03, PERF-11; M18 §15.3, ADR 0117).
 *
 * - `perf:check` (in `ci:static`, right after `build` and `check:bundle`) measures the `eager`,
 *   `core` and `total` gzip groups of `apps/sandbox/dist` and `apps/demo/dist`
 *   (`bundle_budget.ts`) and fails with TAE9718 when a group is more than the budget file's
 *   `regression` (10 %) above its accepted baseline or `core` is above `limits.load.coreGzipBytes`
 *   (1.5 MB). An app without a baseline is reported with TAE9719 and passes. M22 (§4.6): it also
 *   sums the vendored fonts (`font_budget.ts`) and fails with TAE9718 above `limits.fonts`.
 * - `perf:accept` (`perf_check.ts --accept`) writes the measured groups into the budget file's
 *   `bundles`. The build output is deterministic, so a local plain `deno task build` is fine.
 * - `perf:check --download <report.json>` (M22 §18) checks a saved First Playable Set report
 *   (`download_budget.ts`) instead and fails with TAE9730 over `limits.download`.
 *
 * Both need a plain production build: `deno task e2e` rebuilds `dist` with automation on.
 *
 * @module
 */

import { toolchainErrors } from "../toolchain/toolchain_errors.ts";
import {
  BUDGETS_PATH,
  type BundleSizes,
  formatBudgets,
  type PerfBudgets,
  readBudgets,
} from "./budgets.ts";
import { compareBundles, measureApps } from "./bundle_budget.ts";
import {
  checkDownloadBudget,
  describeDownloadReport,
  readDownloadReport,
} from "./download_budget.ts";
import { compareFonts, measureFonts } from "./font_budget.ts";

/** The budget file with `bundles` replaced by `measured` (other apps' baselines kept). */
export function acceptBundles(
  budgets: PerfBudgets,
  measured: Readonly<Record<string, BundleSizes>>,
): PerfBudgets {
  return { ...budgets, bundles: { ...budgets.bundles, ...measured } };
}

/** Options of {@link runPerfCheck} (tests point them at temp folders). */
export interface PerfCheckOptions {
  readonly accept: boolean;
  readonly budgetsPath?: string | URL;
  readonly appsDir?: URL;
  readonly apps?: readonly string[];
}

/** Runs the check or the accept; returns the exit code and prints the report. */
export async function runPerfCheck(options: PerfCheckOptions): Promise<number> {
  const budgetsPath = options.budgetsPath ?? BUDGETS_PATH;
  const budgets = await readBudgets(budgetsPath);
  const measured = await measureApps(options.appsDir, options.apps);
  if (options.accept) {
    await Deno.writeTextFile(budgetsPath, formatBudgets(acceptBundles(budgets, measured)));
    const lines = Object.entries(measured).map(([app, sizes]) =>
      `${app}: eager ${sizes.eager}, core ${sizes.core}, total ${sizes.total} bytes gzip`
    );
    console.log(`perf:accept wrote the bundle baselines:\n- ${lines.join("\n- ")}`);
    return 0;
  }
  const result = compareBundles(
    measured,
    budgets.bundles,
    budgets.regression,
    budgets.limits.load.coreGzipBytes,
  );
  console.log(`Bundle groups (gzip):\n- ${result.lines.join("\n- ")}`);
  const fonts = compareFonts(await measureFonts(), budgets.limits.fonts);
  console.log(`Vendored fonts (WOFF2 bytes):\n- ${fonts.lines.join("\n- ")}`);
  const problems = [...result.problems, ...fonts.problems];
  if (result.missing.length > 0) {
    console.warn(toolchainErrors.missingBaseline({ ids: result.missing }).message);
  }
  if (problems.length > 0) {
    console.error(toolchainErrors.bundleOverBudget({ problems }).message);
    return 1;
  }
  console.log("perf:check passed.");
  return 0;
}

/**
 * `perf:check --download <report.json>` (M22 §18): checks a saved First Playable Set report (the
 * demo e2e's or `template:smoke`'s `download-report.json`) against
 * `limits.download.firstPlayableGzipBytes`; prints the report, returns 1 with TAE9730 over it.
 */
export async function runDownloadCheck(
  reportPath: string,
  budgetsPath: string | URL = BUDGETS_PATH,
): Promise<number> {
  const budgets = await readBudgets(budgetsPath);
  const report = await readDownloadReport(reportPath);
  console.log(describeDownloadReport(report, budgets.limits.download.firstPlayableGzipBytes));
  try {
    checkDownloadBudget(report, budgets);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
  console.log("perf:check --download passed.");
  return 0;
}

/** The report path after `--download`, null without the flag; throws when the path is missing. */
export function downloadArgument(args: readonly string[]): string | null {
  const index = args.indexOf("--download");
  if (index < 0) return null;
  const path = args[index + 1];
  if (path === undefined || path.startsWith("--")) {
    throw new Error("perf:check --download needs the path of a download-report.json");
  }
  return path;
}

if (import.meta.main) {
  try {
    const download = downloadArgument(Deno.args);
    if (download !== null) Deno.exit(await runDownloadCheck(download));
    Deno.exit(await runPerfCheck({ accept: Deno.args.includes("--accept") }));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    Deno.exit(1);
  }
}
