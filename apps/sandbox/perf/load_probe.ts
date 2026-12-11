/**
 * `deno task probe:load` (M23 contract §8.1, PERF-03 and PERF-14 on a real GPU): the cold and
 * warm load of each showcase Level. Not part of `ci`; run it on the reference desktop with a
 * discrete GPU and record the printed lines on the milestone page.
 *
 * 1. Without `--url`, build the sandbox for automation and serve it with `vite preview` (the
 *    `serve_and_test.ts` helpers, as `probe:fps` does) and probe the four Look Target Levels;
 *    with `--url`, probe the running Game at its `--level`s (default its start Level).
 * 2. Launch Chromium headed on a real-GPU channel (`TOYART_E2E_CHANNEL`, default `chrome`).
 * 3. Per Level:
 *    - **cold**: a fresh browser context, `?nocache=1` (the Generation Cache bypassed), the
 *      network throttled to `--throttle-mbit` (default `limits.load.throttleMbit`) down, 5 up,
 *      40 ms, HTTP cache off; wait for `__toyart.state().ready`, read the load report
 *      (`__toyart.generation.loadReport()`) and `firstPlayableMs`, then drain
 *      `__toyart.generation.whenIdle()` and time it (the bakes the cache missed run after the first
 *      playable Frame);
 *    - **filling** then **warm**: one shared context with the cache on and the same throttle: the
 *      filling open stores every bake (drained), the warm open is measured like the cold one.
 * 4. Verdict (`load_verdict.ts`): cold `firstPlayableMs ≤ limits.load.firstPlayableMs`, and warm
 *    generation ≤ `limits.generation.warmCacheRatio` × cold; each breach prints TAE9735. Each
 *    Level's record goes to `apps/sandbox/perf/out/load-<level>-<yyyy-mm-dd>.json` (git-ignored);
 *    the probe exits 1 when any Level failed.
 *
 * The load report's M23 warm-up split (`compileMs`, `hiddenFramesMs`, `presentMs`) is printed with
 * each run.
 *
 * @module
 */

import { type Browser, type BrowserContext, chromium, type Page } from "playwright";
import type {} from "@toyart/engine"; // the Window.__toyart declaration
import {
  buildApps,
  SERVED_APPS,
  startPreview,
  stopServer,
  waitForServer,
} from "../e2e/serve_and_test.ts";
import { throttleNetwork } from "../e2e/perf_page.ts";
import { LOOK_LEVELS } from "../e2e/look_levels.ts";
import { readBudgets } from "../../../tools/perf/budgets.ts";
import { type LoadProbeArgs, loadProbeUrl, parseLoadProbeArgs } from "./load_probe_args.ts";
import {
  describeLoadRun,
  generationWorkMs,
  type LoadLimits,
  type LoadRun,
  loadVerdict,
  type ProbedLoadReport,
} from "./load_verdict.ts";

/** Longest wait for a Level to become ready and report its load, ms. */
const READY_TIMEOUT_MS = 180_000;

/** The probe's network conditions besides the download rate (as `look_load.e2e.ts`). */
const UPLOAD_MBIT = 5;
const LATENCY_MS = 40;

/** One Level to probe: the base URL and its `?level=` name (null: the Game's start Level). */
interface LoadTarget {
  readonly name: string;
  readonly base: string;
  readonly level: string | null;
}

/** Launches Chromium headed on a real-GPU channel. */
function launchProbeBrowser(): Promise<Browser> {
  return chromium.launch({
    channel: Deno.env.get("TOYART_E2E_CHANNEL") ?? "chrome",
    headless: false,
    args: ["--enable-unsafe-webgpu"],
  });
}

/** A desktop context with the probe's network throttle on every page it opens. */
async function throttledPage(
  context: BrowserContext,
  downMbit: number,
): Promise<Page> {
  const page = await context.newPage();
  await throttleNetwork(page, context, { downMbit, upMbit: UPLOAD_MBIT, latencyMs: LATENCY_MS });
  return page;
}

/** Opens `url` in `page`, waits for the load report and drains the deferred bakes. */
async function measureOpen(page: Page, url: string): Promise<LoadRun> {
  await page.goto(url);
  await page.waitForFunction(
    () => {
      // deno-lint-ignore no-window
      const toyart = window.__toyart;
      // `ready` and the load report come one Frame before `firstPlayableMs` is set.
      const state = toyart?.state();
      return state?.ready === true && state.firstPlayableMs !== null &&
        toyart!.generation.loadReport() !== null;
    },
    undefined,
    { timeout: READY_TIMEOUT_MS, polling: 250 },
  );
  const measured = await page.evaluate(() => {
    // deno-lint-ignore no-window
    const toyart = window.__toyart!;
    return {
      firstPlayableMs: toyart.state().firstPlayableMs ?? 0,
      report: toyart.generation.loadReport(),
    };
  });
  const started = performance.now();
  // deno-lint-ignore no-window
  await page.evaluate(() => window.__toyart!.generation.whenIdle());
  return {
    firstPlayableMs: measured.firstPlayableMs,
    report: measured.report as unknown as ProbedLoadReport,
    deferredMs: performance.now() - started,
  };
}

/** The cold open, then the filling and warm opens of one Level. */
async function probeLevel(
  browser: Browser,
  target: LoadTarget,
  args: LoadProbeArgs,
  downMbit: number,
): Promise<{ cold: LoadRun; warm: LoadRun }> {
  const viewport = { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 };
  const urlOf = (cold: boolean) =>
    loadProbeUrl(target.base, { level: target.level, quality: args.quality, cold });
  const coldContext = await browser.newContext(viewport);
  let cold: LoadRun;
  try {
    cold = await measureOpen(await throttledPage(coldContext, downMbit), urlOf(true));
  } finally {
    await coldContext.close();
  }
  console.log(describeLoadRun(`${target.name} cold`, cold));
  const shared = await browser.newContext(viewport);
  try {
    const page = await throttledPage(shared, downMbit);
    const filling = await measureOpen(page, urlOf(false));
    console.log(describeLoadRun(`${target.name} filling`, filling));
    const warm = await measureOpen(page, urlOf(false));
    console.log(describeLoadRun(`${target.name} warm`, warm));
    return { cold, warm };
  } finally {
    await shared.close();
  }
}

/** Probes every target; prints and writes each record; returns the number of failed Levels. */
async function runTargets(targets: readonly LoadTarget[], args: LoadProbeArgs): Promise<number> {
  const { limits: budgetLimits } = await readBudgets();
  const limits: LoadLimits = {
    firstPlayableMs: budgetLimits.load.firstPlayableMs,
    warmCacheRatio: budgetLimits.generation.warmCacheRatio,
  };
  const downMbit = args.throttleMbit ?? budgetLimits.load.throttleMbit;
  const outDir = new URL("./out/", import.meta.url);
  await Deno.mkdir(outDir, { recursive: true });
  const date = new Date().toISOString().slice(0, 10);
  const browser = await launchProbeBrowser();
  let failed = 0;
  try {
    for (const target of targets) {
      const { cold, warm } = await probeLevel(browser, target, args, downMbit);
      const failures = loadVerdict(target.name, cold, warm, limits);
      const record = {
        level: target.name,
        browser: browser.version(),
        quality: args.quality,
        throttleMbit: downMbit,
        cold,
        warm,
        generationMs: { cold: generationWorkMs(cold), warm: generationWorkMs(warm) },
        limits,
        failures: failures.map((failure) => failure.message.split("\n")[0]),
      };
      const json = JSON.stringify(record, null, 2);
      const slug = target.name.replace(/[^A-Za-z0-9.-]+/g, "-");
      await Deno.writeTextFile(new URL(`load-${slug}-${date}.json`, outDir), `${json}\n`);
      if (failures.length === 0) {
        console.log(
          `PASS ${target.name}: cold first playable ${Math.round(cold.firstPlayableMs)} ms, ` +
            `warm generation ${Math.round(generationWorkMs(warm))} of ` +
            `${Math.round(generationWorkMs(cold))} ms`,
        );
      } else {
        failed++;
        for (const failure of failures) console.error(`FAIL ${failure.message}`);
      }
    }
  } finally {
    await browser.close();
  }
  return failed;
}

/** `--url`: the running Game at its `--level`s, or at its start Level. */
function gameTargets(url: string, args: LoadProbeArgs): LoadTarget[] {
  if (args.levels.length === 0) return [{ name: "start", base: url, level: null }];
  return args.levels.map((level) => ({ name: level, base: url, level }));
}

/** The sandbox's Look Targets (or `--level`s) against a fresh automation build. */
async function probeSandbox(args: LoadProbeArgs): Promise<number> {
  const app = SERVED_APPS.find((served) => served.name === "sandbox")!;
  const buildCode = await buildApps("sandbox");
  if (buildCode !== 0) return buildCode;
  const server = startPreview(app);
  try {
    await waitForServer(app, server);
    const origin = `http://localhost:${app.port}/`;
    const levels = args.levels.length > 0 ? args.levels : LOOK_LEVELS.map((level) => level.name);
    const targets = levels.map((level) => ({ name: level, base: origin, level }));
    return (await runTargets(targets, args)) === 0 ? 0 : 1;
  } finally {
    await stopServer(server);
  }
}

async function main(): Promise<number> {
  try {
    const args = parseLoadProbeArgs(Deno.args);
    if (args.url === undefined) return await probeSandbox(args);
    return (await runTargets(gameTargets(args.url, args), args)) === 0 ? 0 : 1;
  } catch (error) {
    console.error(`probe:load: ${error instanceof Error ? error.message : error}`);
    return 1;
  }
}

if (import.meta.main) Deno.exit(await main());
