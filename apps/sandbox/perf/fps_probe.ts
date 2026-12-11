/**
 * `deno task probe:fps` (M03 contract §16.1, exit criterion 5): the Diorama reference Level at
 * 60 fps on `high` in desktop Chromium with a mid-range GPU. Not part of `ci`; run it on a desktop
 * with a discrete GPU and a display of at least 60 Hz, and record the printed JSON on the
 * milestone page under "Performance record".
 *
 * 1. Build the sandbox with `VITE_TOYART_AUTOMATION=true` and serve it with `vite preview`
 *    (the `serve_and_test.ts` helpers; a plain `deno task build` has no `__toyart`).
 * 2. Launch Chromium on a real-GPU channel (`TOYART_E2E_CHANNEL`, default `chrome`; `msedge` works
 *    too), headed (real GPU, vsync), 1920 × 1080, device scale 1.
 * 3. Open `/?level=referenceDiorama&quality=high&renderer=webgpu&automation=1&profile=1` (not
 *    paused: idle motion, cutout wobble and dust motes run).
 * 4. Fail unless `renderInfo().backend` is `webgpu` (the criterion is about the WebGPU path).
 * 5. Settle (`__toyart.settle()`, M24 §3.5), warm up 3 s, measure 10 s, read `__toyart.frameTimes()` (the last 600 Frame durations) and
 *    `__toyart.perf()`; only the Frames of the 10 s window count (`windowFrames`: at 30 fps the
 *    600 Frames reach back past the warm-up into the Level's load).
 * 6. Pass: mean fps ≥ 58 and p95 Frame time ≤ 18.5 ms. Print and write
 *    `apps/sandbox/perf/out/fps-<yyyy-mm-dd>.json` (git-ignored).
 *
 * Since M11 the probe has cases (`probe_cases.ts`): `--case procgen-grass` opens
 * `level.procgen-grass` (10,000 instanced grass tufts, M11 exit criterion 4) and also records the
 * generated instances;
 * `--case all` runs every case. Other cases write `fps-<case>-<yyyy-mm-dd>.json`.
 *
 * Since M18 (contract §4.4, arguments in `probe_args.ts`):
 *
 * - `--url <game url>` probes a running Game (a Starter Template from `dotnet run`) instead of
 *   the sandbox build (`fps-url-<date>.json`); any backend is accepted there.
 * - `--mobile` emulates the phone (390 × 844, touch, device scale 3, 4× CPU throttle) at
 *   `quality=low`; pass is mean ≥ 29 fps and p95 ≤ 36 ms (`*-mobile-<date>.json`).
 * - `--bots <n>` (with `--url`) runs `deno task soak --url <origin> --bots <n>` alongside the
 *   measurement and stops it afterwards.
 * - `--seconds <n>` sets the measuring window (default 10).
 * - Every record adds `simulationMs`, `renderCpuMs`, `gpuMs` (mean, p95) from `__toyart.perf()`,
 *   draw calls, triangles, the dynamic resolution scale and the Quality level
 *   (`probe_verdict.ts`); desktop runs also need the simulation and render CPU means within
 *   `limits.frame.desktopHigh` of `tools/perf/budgets.json`.
 *
 * Since M21 (§18.3): the cases `look-meadow`, `look-glade`, `look-village` and `look-desert`
 * (PERF-01 on the Look Target Levels, `high`; skipped with a note while a Level does not exist
 * yet), and `--ultra`, which measures at `quality=ultra` and records the frame time with no pass
 * mark (`*-ultra-<date>.json`, "RECORDED").
 *
 * @module
 */

import { type Browser, chromium, type Page } from "playwright";
import type {} from "@toyart/engine"; // the Window.__toyart declaration
import {
  buildApps,
  SERVED_APPS,
  startPreview,
  stopServer,
  waitForServer,
} from "../e2e/serve_and_test.ts";
import { waitUntilReady } from "../e2e/hello_scenario.ts";
import { perf, PHONE_CONTEXT, PHONE_CPU_THROTTLE, throttleCpu } from "../e2e/perf_page.ts";
import { readBudgets } from "../../../tools/perf/budgets.ts";
import { type FpsRecord, frameStats, windowFrames } from "./frame_stats.ts";
import { caseQuery, parseProbeArgs, type ProbeArgs, probeUrl } from "./probe_args.ts";
import { PROBE_CASES, type ProbeCase } from "./probe_cases.ts";
import { levelAvailable, missingLevelNote } from "../e2e/look_levels.ts";
import {
  type DesktopCpuLimits,
  perfColumns,
  type ProbePerfColumns,
  recordFailures,
} from "./probe_verdict.ts";

/** Warm-up before the measuring window, ms. */
const WARM_UP_MS = 3_000;

/** Time the Soak Bots get to join and spread out before the warm-up, ms. */
const BOTS_SETTLE_MS = 10_000;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** One probe target: a sandbox case or a Game URL. */
interface ProbeTarget {
  /** Output name (`reference-diorama`, `procgen-grass`, `url`). */
  readonly name: string;
  readonly pageUrl: string;
  /** Record `generatedInstances` (cases with generated content). */
  readonly recordGeneratedInstances: boolean;
  /** Fail unless the backend is WebGPU (the sandbox desktop criterion). */
  readonly requireWebgpu: boolean;
}

/** What one probe run records. */
type ProbeRecord = FpsRecord & ProbePerfColumns & {
  readonly mobile: boolean;
  readonly ultra: boolean;
  readonly bots: number;
  readonly seconds: number;
  readonly generatedInstances?: number;
};

/** Launches Chromium headed on a real-GPU channel. */
function launchProbeBrowser(): Promise<Browser> {
  return chromium.launch({
    channel: Deno.env.get("TOYART_E2E_CHANNEL") ?? "chrome",
    headless: false,
    args: ["--enable-unsafe-webgpu"],
  });
}

/** Steps 2 to 5 for one target. */
async function measure(target: ProbeTarget, args: ProbeArgs): Promise<ProbeRecord> {
  const browser = await launchProbeBrowser();
  try {
    const context = await browser.newContext(
      args.mobile
        ? PHONE_CONTEXT
        : { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 },
    );
    const page = await context.newPage();
    if (args.mobile) await throttleCpu(page, context, PHONE_CPU_THROTTLE);
    const consoleErrors: string[] = [];
    await page.goto(target.pageUrl);
    await waitUntilReady(page, consoleErrors);
    if (args.popScreens) await popScreens(page);
    // M24 §3.5: settle (every Work Queue idle), then the warm-up delay. A Game that does not settle
    // (Soak Bots keep streaming Chunks) is measured anyway, with the pending queues logged.
    // deno-lint-ignore no-window
    const settled = await page.evaluate(() => window.__toyart!.settle());
    if (!settled.settled) {
      console.warn(`${target.name}: not settled, pending ${JSON.stringify(settled.pending)}`);
    }
    // deno-lint-ignore no-window
    const backend = await page.evaluate(() => window.__toyart!.renderInfo().backend);
    if (target.requireWebgpu && backend !== "webgpu") {
      throw new Error(
        `renderInfo().backend is "${backend}": the criterion is about the WebGPU path ` +
          "(set TOYART_E2E_CHANNEL to a browser with WebGPU on this GPU)",
      );
    }
    await perf(page); // enables profiling where `profile=1` did not
    await delay(WARM_UP_MS);
    const windowStart = await page.evaluate(() => performance.now());
    await delay(args.seconds * 1000);
    const snapshot = await perf(page);
    const result = await page.evaluate(async (start) => {
      // deno-lint-ignore no-window
      const t = window.__toyart!;
      const gpu = navigator as unknown as {
        gpu?: {
          requestAdapter(): Promise<{ info?: { description?: string; vendor?: string } } | null>;
        };
      };
      const adapter = await gpu.gpu?.requestAdapter();
      const info = t.renderInfo();
      return {
        gpu: adapter?.info?.description || adapter?.info?.vendor || "unknown",
        frameTimes: t.frameTimes(),
        windowMs: performance.now() - start,
        drawCalls: info.drawCalls,
        programs: info.programs,
        generatedInstances: info.generated.visibleInstances,
      };
    }, windowStart);
    const frameTimes = windowFrames(result.frameTimes, result.windowMs);
    if (frameTimes.length === 0) throw new Error("__toyart.frameTimes() is empty");
    return {
      gpu: result.gpu,
      browser: browser.version(),
      backend,
      ...frameStats(frameTimes),
      programs: result.programs,
      ...perfColumns(snapshot),
      drawCalls: result.drawCalls,
      mobile: args.mobile,
      ultra: args.ultra,
      bots: args.bots,
      seconds: args.seconds,
      ...(target.recordGeneratedInstances ? { generatedInstances: result.generatedInstances } : {}),
    };
  } finally {
    await browser.close();
  }
}

/** Starts `bots` Soak Bots against the Game at `url` for longer than the probe takes. */
function startBots(url: string, bots: number, seconds: number): Deno.ChildProcess {
  const minutes = Math.ceil((seconds + 120) / 60);
  const origin = new URL(url).origin;
  return new Deno.Command(Deno.execPath(), {
    args: ["task", "soak", "--url", origin, "--bots", `${bots}`, "--minutes", `${minutes}`],
    stdout: "inherit",
    stderr: "inherit",
  }).spawn();
}

/** Stops the Soak Bots and waits for the process. */
async function stopBots(bots: Deno.ChildProcess): Promise<void> {
  try {
    bots.kill("SIGTERM");
  } catch {
    // already exited
  }
  await bots.status;
}

/** Prints and writes one record; returns whether it passed. */
async function report(
  target: ProbeTarget,
  record: ProbeRecord,
  limits: DesktopCpuLimits,
): Promise<boolean> {
  const failures = recordFailures(record, record, limits);
  const json = JSON.stringify({ case: target.name, ...record, failures }, null, 2);
  console.log(json);
  const outDir = new URL("./out/", import.meta.url);
  await Deno.mkdir(outDir, { recursive: true });
  const date = new Date().toISOString().slice(0, 10);
  const prefix = target.name === PROBE_CASES[0].name ? "fps" : `fps-${target.name}`;
  const suffix = record.mobile ? "-mobile" : record.ultra ? "-ultra" : "";
  await Deno.writeTextFile(new URL(`${prefix}${suffix}-${date}.json`, outDir), `${json}\n`);
  const summary = `mean ${record.meanFps.toFixed(1)} fps, p95 ${record.p95Ms.toFixed(2)} ms`;
  console.log(
    record.ultra
      ? `RECORDED ${target.name} (ultra, no pass mark): ${summary}`
      : failures.length === 0
      ? `PASS ${target.name}: ${summary}`
      : `FAIL ${target.name}: ${failures.join("; ")}`,
  );
  return failures.length === 0;
}

/** A sandbox case as a target on `origin`. */
function caseTarget(origin: string, probe: ProbeCase, args: ProbeArgs): ProbeTarget {
  const mobile = args.mobile;
  return {
    name: probe.name,
    pageUrl: `${origin}/?${caseQuery(probe.query, mobile, args.ultra)}`,
    recordGeneratedInstances: probe.recordGeneratedInstances,
    requireWebgpu: !mobile,
  };
}

/** Measures every target; returns the number that failed. */
async function runTargets(targets: readonly ProbeTarget[], args: ProbeArgs): Promise<number> {
  const limits = (await readBudgets()).limits.frame.desktopHigh;
  let failed = 0;
  for (const target of targets) {
    if (!await report(target, await measure(target, args), limits)) failed++;
  }
  return failed;
}

/** `--url`: one target on a running Game, with Soak Bots when asked. */
async function probeGame(url: string, args: ProbeArgs): Promise<number> {
  const target: ProbeTarget = {
    name: "url",
    pageUrl: probeUrl(url, args.mobile, args.ultra),
    recordGeneratedInstances: false,
    requireWebgpu: false,
  };
  const bots = args.bots > 0 ? startBots(url, args.bots, args.seconds) : undefined;
  try {
    if (bots !== undefined) await delay(BOTS_SETTLE_MS);
    return (await runTargets([target], args)) === 0 ? 0 : 1;
  } finally {
    if (bots !== undefined) await stopBots(bots);
  }
}

/** The sandbox cases against a fresh automation build. */
async function probeSandbox(args: ProbeArgs): Promise<number> {
  const app = SERVED_APPS.find((served) => served.name === "sandbox")!;
  const buildCode = await buildApps("sandbox");
  if (buildCode !== 0) return buildCode;
  const server = startPreview(app);
  try {
    await waitForServer(app, server);
    const origin = `http://localhost:${app.port}`;
    const cases: ProbeCase[] = [];
    for (const probe of args.cases) {
      if (probe.lookLevel === undefined || await levelAvailable(probe.lookLevel)) {
        cases.push(probe);
      } else console.log(missingLevelNote(probe.lookLevel, `probe case ${probe.name}`));
    }
    const targets = cases.map((probe) => caseTarget(origin, probe, args));
    return (await runTargets(targets, args)) === 0 ? 0 : 1;
  } finally {
    await stopServer(server);
  }
}

async function main(): Promise<number> {
  try {
    const args = parseProbeArgs(Deno.args);
    return args.url !== undefined ? await probeGame(args.url, args) : await probeSandbox(args);
  } catch (error) {
    console.error(`probe:fps: ${error instanceof Error ? error.message : error}`);
    return 1;
  }
}

if (import.meta.main) Deno.exit(await main());

/** `--pop-screens`: pops Screens until none is open (at most 8, a title and what it opened). */
async function popScreens(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (let i = 0; i < 8 && document.querySelector("[data-toy-screen]") !== null; i++) {
      // deno-lint-ignore no-window
      window.__toyart!.popScreen();
    }
  });
}
