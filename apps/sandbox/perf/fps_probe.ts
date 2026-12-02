/**
 * `deno task probe:fps` (M03 contract §16.1, exit criterion 5): the Diorama reference Level at
 * 60 fps on `high` in desktop Chromium with a mid-range GPU. Not part of `ci`; run it on a desktop
 * with a discrete GPU and a display of at least 60 Hz, and record the printed JSON in
 * `docs/roadmap/m03-style-system.md` under "Performance record".
 *
 * 1. Build the sandbox with `VITE_TOYART_AUTOMATION=true` and serve it with `vite preview`
 *    (the `serve_and_test.ts` helpers; a plain `deno task build` has no `__toyart`).
 * 2. Launch Chromium on a real-GPU channel (`TOYART_E2E_CHANNEL`, default `chrome`; `msedge` works
 *    too), headed (real GPU, vsync), 1920 × 1080, device scale 1.
 * 3. Open `/?level=referenceDiorama&quality=high&renderer=webgpu&automation=1` (not paused: idle
 *    motion, cutout wobble and dust motes run).
 * 4. Fail unless `renderInfo().backend` is `webgpu` (the criterion is about the WebGPU path).
 * 5. Warm up 3 s, wait 10 s, read `__toyart.frameTimes()` (the last 600 Frame durations).
 * 6. Pass: mean fps ≥ 58 and p95 Frame time ≤ 18.5 ms. Print and write
 *    `apps/sandbox/perf/out/fps-<yyyy-mm-dd>.json` (git-ignored).
 *
 * Since M11 the probe has cases (`probe_cases.ts`): `--case procgen-grass` opens
 * `level.procgen-grass` (10,000 instanced grass tufts, M11 exit criterion 4), waits for
 * `__toyart.generation.whenIdle()` before the warm-up and also records the generated instances;
 * `--case all` runs every case. Other cases write `fps-<case>-<yyyy-mm-dd>.json`.
 *
 * @module
 */

import { chromium } from "playwright";
import type {} from "@toyart/engine"; // the Window.__toyart declaration
import {
  buildApps,
  SERVED_APPS,
  startPreview,
  stopServer,
  waitForServer,
} from "../e2e/serve_and_test.ts";
import { waitUntilReady } from "../e2e/hello_scenario.ts";
import { FPS_CRITERION, type FpsRecord, frameStats, meetsCriterion } from "./frame_stats.ts";
import { PROBE_CASES, type ProbeCase, selectProbeCases } from "./probe_cases.ts";

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Steps 2 to 5 against a served sandbox, for one probe case. */
async function measure(
  url: string,
  probe: ProbeCase,
): Promise<FpsRecord & { readonly generatedInstances?: number }> {
  const browser = await chromium.launch({
    channel: Deno.env.get("TOYART_E2E_CHANNEL") ?? "chrome",
    headless: false,
    args: ["--enable-unsafe-webgpu"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 1,
    });
    const consoleErrors: string[] = [];
    await page.goto(`${url}/?${probe.query}`);
    await waitUntilReady(page, consoleErrors);
    // deno-lint-ignore no-window
    if (probe.waitForGeneration) await page.evaluate(() => window.__toyart!.generation.whenIdle());
    // deno-lint-ignore no-window
    const backend = await page.evaluate(() => window.__toyart!.renderInfo().backend);
    if (backend !== "webgpu") {
      throw new Error(
        `renderInfo().backend is "${backend}": the criterion is about the WebGPU path ` +
          "(set TOYART_E2E_CHANNEL to a browser with WebGPU on this GPU)",
      );
    }
    await delay(3_000);
    await delay(10_000);
    const result = await page.evaluate(async () => {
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
        drawCalls: info.drawCalls,
        programs: info.programs,
        generatedInstances: info.generated.visibleInstances,
      };
    });
    if (result.frameTimes.length === 0) throw new Error("__toyart.frameTimes() is empty");
    return {
      gpu: result.gpu,
      browser: browser.version(),
      backend,
      ...frameStats(result.frameTimes),
      drawCalls: result.drawCalls,
      programs: result.programs,
      ...(probe.waitForGeneration ? { generatedInstances: result.generatedInstances } : {}),
    };
  } finally {
    await browser.close();
  }
}

async function main(): Promise<number> {
  let probes: ProbeCase[];
  try {
    probes = selectProbeCases(Deno.args);
  } catch (error) {
    console.error(`probe:fps: ${error instanceof Error ? error.message : error}`);
    return 1;
  }
  const app = SERVED_APPS.find((served) => served.name === "sandbox")!;
  const buildCode = await buildApps("sandbox");
  if (buildCode !== 0) return buildCode;
  const server = startPreview(app);
  try {
    await waitForServer(app, server);
    let failed = 0;
    for (const probe of probes) {
      const record = await measure(`http://localhost:${app.port}`, probe);
      const pass = meetsCriterion(record);
      const json = JSON.stringify({ case: probe.name, ...record }, null, 2);
      console.log(json);
      const outDir = new URL("./out/", import.meta.url);
      await Deno.mkdir(outDir, { recursive: true });
      const date = new Date().toISOString().slice(0, 10);
      const prefix = probe === PROBE_CASES[0] ? "fps" : `fps-${probe.name}`;
      await Deno.writeTextFile(new URL(`${prefix}-${date}.json`, outDir), `${json}\n`);
      console.log(
        pass
          ? `PASS ${probe.name}: mean ${record.meanFps.toFixed(1)} fps, p95 ${
            record.p95Ms.toFixed(2)
          } ms`
          : `FAIL ${probe.name}: need mean >= ${FPS_CRITERION.minMeanFps} fps and p95 <= ${FPS_CRITERION.maxP95Ms} ms`,
      );
      if (!pass) failed++;
    }
    return failed === 0 ? 0 : 1;
  } catch (error) {
    console.error(`probe:fps: ${error instanceof Error ? error.message : error}`);
    return 1;
  } finally {
    await stopServer(server);
  }
}

if (import.meta.main) Deno.exit(await main());
