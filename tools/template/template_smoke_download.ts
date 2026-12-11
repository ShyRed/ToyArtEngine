/**
 * The `download` step of `template:smoke --mode run` (PERF-13, M22 contract §18): the generated
 * Game's First Playable Set within the 3 MB download budget.
 *
 * 1. `deno task build` in `client/` with `VITE_TOYART_AUTOMATION=true`, into its own folder under
 *    the temp folder ({@link DOWNLOAD_DIST_FOLDER}), so the Game's `client/dist/` (which a Release
 *    build embeds) never holds an automation build.
 * 2. `vite preview` of that folder on a free port: the production files as a real load fetches
 *    them, without the Game server (the First Playable Frame needs no Room).
 * 3. SwiftShader Chromium opens `/?automation=1&quality=high` (pinned: `auto` may pick `low` on
 *    SwiftShader and measure only the smaller `low` asset variants), waits for
 *    `__toyart.loadReport()` (non-null from the first playable Frame on), and {@link recordDownloadReport} measures the paths against the
 *    build, writes `download-report.json` ({@link downloadReportPath}) and throws TAE9730 above
 *    `limits.download.firstPlayableGzipBytes`.
 *
 * Console errors are not this step's concern (the browser step checks them against the real
 * server); only the First Playable Set is.
 *
 * @module
 */

import type { PageLoadReport } from "@toyart/engine";
import { SWIFTSHADER_FLAGS } from "../../apps/sandbox/e2e/browser_flags.ts";
import { type DownloadReport, recordDownloadReport } from "../perf/download_budget.ts";
import { findFreePort, waitForHttp } from "../server/smoke_checks.ts";
import { timeoutWithin } from "./smoke_output.ts";
import { treeKillCommand } from "./template_smoke_checks.ts";

/** The automation build's folder, under the smoke run's temp folder. */
export const DOWNLOAD_DIST_FOLDER = "download-dist";
/**
 * The preview and the first playable Frame on SwiftShader, after the build. The CI `template` job
 * keeps its 10 minutes (ADR 0136), so a hang must fail here, before GitHub cancels the job.
 */
const DOWNLOAD_BUDGET_MS = 120_000;
/** `vite preview` answers within this. */
const PREVIEW_TIMEOUT_MS = 30_000;
/** SwiftShader compiles the start Level's shaders before the first playable Frame. */
const FIRST_PLAYABLE_TIMEOUT_MS = 90_000;

/** What the step needs from the smoke run. */
export interface TemplateDownloadOptions {
  /** The template short name, the report's `app`. */
  readonly template: string;
  /** The generated Game's `client/` folder. */
  readonly client: string;
  /** The smoke run's temp folder. */
  readonly temp: string;
  /** The running Deno. */
  readonly deno: string;
  /** The Game steps' environment. */
  readonly env: Record<string, string>;
}

/** `deno` arguments that build the client into `outDir` (the client's own `build` task plus it). */
export function downloadBuildArguments(outDir: string): string[] {
  return ["task", "build", "--outDir", outDir, "--emptyOutDir"];
}

/** `deno` arguments that serve `outDir` with `vite preview` on `port` (127.0.0.1 only). */
export function downloadPreviewArguments(outDir: string, port: number): string[] {
  return [
    "run",
    "-A",
    "npm:vite",
    "preview",
    "--configLoader",
    "native",
    "--outDir",
    outDir,
    "--host",
    "127.0.0.1",
    "--port",
    String(port),
    "--strictPort",
  ];
}

/**
 * Where the report goes: `TOYART_TEMPLATE_REPORT_DIR` (CI uploads it) as
 * `<dir>/<template>/download-report.json`, else `<temp>/download-report.json`.
 */
export function downloadReportPath(
  template: string,
  temp: string,
  reportDir: string | undefined = Deno.env.get("TOYART_TEMPLATE_REPORT_DIR"),
): string {
  if (reportDir === undefined || reportDir === "") return `${temp}/download-report.json`;
  return `${reportDir.replace(/[\/\\]+$/, "")}/${template}/download-report.json`;
}

/** Runs the step (see the module doc); throws TAE9730 over the budget. */
export async function checkTemplateDownload(
  options: TemplateDownloadOptions,
): Promise<DownloadReport> {
  const outDir = `${options.temp}/${DOWNLOAD_DIST_FOLDER}`;
  const env = { ...options.env, VITE_TOYART_AUTOMATION: "true" };
  const buildArgs = downloadBuildArguments(outDir);
  console.log(`$ VITE_TOYART_AUTOMATION=true deno ${buildArgs.join(" ")}   (in ${options.client})`);
  const build = await new Deno.Command(options.deno, {
    args: buildArgs,
    cwd: options.client,
    env,
    clearEnv: true,
    stdin: "null",
  }).output();
  if (build.code !== 0) throw new Error(`the automation build exited with code ${build.code}`);

  const deadline = Date.now() + DOWNLOAD_BUDGET_MS;
  const port = findFreePort();
  const origin = `http://127.0.0.1:${port}`;
  const preview = new Deno.Command(options.deno, {
    args: downloadPreviewArguments(outDir, port),
    cwd: options.client,
    env,
    clearEnv: true,
    stdin: "null",
    stdout: "null",
    stderr: "inherit",
  }).spawn();
  try {
    await waitForHttp(`${origin}/`, async (response) => {
      await response.body?.cancel();
      return response.status === 200;
    }, { timeoutMs: timeoutWithin(deadline, Date.now(), PREVIEW_TIMEOUT_MS), intervalMs: 500 });
    const paths = await firstPlayablePaths(origin, deadline);
    const reportPath = downloadReportPath(options.template, options.temp);
    await Deno.mkdir(reportPath.slice(0, reportPath.lastIndexOf("/")), { recursive: true });
    return await recordDownloadReport({ dist: outDir, paths, app: options.template, reportPath });
  } finally {
    await stopPreview(preview);
  }
}

/** `__toyart.loadReport().resources` of a cold load of `origin` in SwiftShader Chromium. */
async function firstPlayablePaths(origin: string, deadline: number): Promise<string[]> {
  // Loaded here, not at the top: Playwright reads the home folder when imported, which the unit
  // tests of this module (run without --allow-sys) must not need.
  const { chromium } = await import("playwright");
  const chrome = await chromium.launch({ args: [...SWIFTSHADER_FLAGS] });
  try {
    const page = await chrome.newPage({ viewport: { width: 640, height: 360 } });
    const timeout = timeoutWithin(deadline, Date.now(), FIRST_PLAYABLE_TIMEOUT_MS);
    page.setDefaultTimeout(timeout);
    await page.goto(`${origin}/?automation=1&quality=high`, { timeout });
    const handle = await page.waitForFunction(
      () =>
        (globalThis as unknown as { __toyart?: { loadReport(): PageLoadReport | null } }).__toyart
          ?.loadReport() ?? null,
      undefined,
      { timeout, polling: 250 },
    );
    const report = await handle.jsonValue() as PageLoadReport;
    return [...report.resources];
  } finally {
    await chrome.close();
  }
}

/** Stops `vite preview` (`taskkill /T /F` on Windows, SIGTERM elsewhere). */
async function stopPreview(process: Deno.ChildProcess): Promise<void> {
  const kill = treeKillCommand(process.pid, Deno.build.os);
  if (kill !== null) {
    await new Deno.Command(kill.command, { args: [...kill.args], stdout: "null", stderr: "null" })
      .output().catch(() => {});
  }
  try {
    process.kill("SIGTERM");
  } catch {
    // already exited
  }
  await process.status;
}
