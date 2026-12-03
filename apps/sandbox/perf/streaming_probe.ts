/**
 * `deno task probe:streaming` (M13 contract §17, §19.2, exit criterion 2): the sandbox Open World
 * streamed during a 5-minute flight at 50 m/s on a real GPU. Not part of `ci` (`streaming.e2e.ts`
 * flies 60 s on CI with headroom); run it on a desktop with a discrete GPU and record the printed
 * JSON in the PR's "Manual checks".
 *
 * 1. Start the DevHost in Development on a temp copy of the sandbox content with the sandbox Vite
 *    dev server (the `server_harness.ts` helpers the DevHost e2e tests use).
 * 2. Launch Chromium on a real-GPU channel (`TOYART_E2E_CHANNEL`, default `chrome`; `msedge` works
 *    too), headed, 1920 × 1080, device scale 1, and open
 *    `/?level=level.open-world&quality=high&renderer=webgpu#tab-guest`.
 * 3. Wait for the Open World Room and the first settle, then fly the Player Character along +x at
 *    50 m/s for 5 minutes (`open_world_page.ts`).
 * 4. Print `game.openWorld.stats()` as JSON, write `apps/sandbox/perf/out/streaming-<date>.json`
 *    (git-ignored), and exit 1 when `activation.maxMs > 2` or `generation.maxMs > 8`
 *    (`streaming_criteria.ts`).
 *
 * Needs the .NET SDK (`global.json`) besides Playwright.
 *
 * @module
 */

import { chromium } from "playwright";
import { findFreePort } from "../../../tools/server/smoke_checks.ts";
import {
  OPEN_WORLD_LEVEL,
  openWorldStats,
  type OpenWorldStatsData,
  settle,
  startFlying,
  stopFlying,
  waitForOpenWorld,
} from "../e2e/open_world_page.ts";
import { createTempRoots, type DevHost, startDevHost, startVite } from "../e2e/server_harness.ts";
import {
  PROBE_FLIGHT_MS,
  PROBE_SPEED_M_PER_S,
  streamingProbeFailures,
} from "./streaming_criteria.ts";

/** Steps 2 and 3 against a running DevHost; returns the stats and the metres flown. */
async function fly(origin: string): Promise<{ stats: OpenWorldStatsData; flownM: number }> {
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
    page.setDefaultTimeout(180_000);
    await page.goto(
      `${origin}/?level=${OPEN_WORLD_LEVEL}&quality=high&renderer=webgpu#tab-guest`,
    );
    await waitForOpenWorld(page, 180_000);
    await settle(page, 180_000);
    await startFlying(page, PROBE_SPEED_M_PER_S);
    await page.waitForTimeout(PROBE_FLIGHT_MS);
    const flownM = await stopFlying(page);
    return { stats: await openWorldStats(page), flownM };
  } finally {
    await browser.close();
  }
}

async function main(): Promise<number> {
  const roots = await createTempRoots();
  const vitePort = findFreePort();
  const vite = await startVite(roots.content, vitePort);
  let host: DevHost | null = null;
  try {
    host = await startDevHost(roots, `http://localhost:${vitePort}`);
    const { stats, flownM } = await fly(host.origin);
    const json = JSON.stringify({ flownM: Math.round(flownM), ...stats }, null, 2);
    console.log(json);
    const outDir = new URL("./out/", import.meta.url);
    await Deno.mkdir(outDir, { recursive: true });
    const date = new Date().toISOString().slice(0, 10);
    await Deno.writeTextFile(new URL(`streaming-${date}.json`, outDir), `${json}\n`);
    const failures = streamingProbeFailures(stats);
    if (failures.length > 0) {
      console.log(`FAIL probe:streaming: ${failures.join("; ")}`);
      return 1;
    }
    console.log(
      `PASS probe:streaming: activation max ${stats.activation.maxMs.toFixed(2)} ms, ` +
        `generation max ${stats.generation.maxMs.toFixed(2)} ms over ${stats.generation.jobs} jobs`,
    );
    return 0;
  } catch (error) {
    console.error(`probe:streaming: ${error instanceof Error ? error.message : error}`);
    return 1;
  } finally {
    await host?.stop();
    await vite.close();
    await roots.remove();
  }
}

if (import.meta.main) Deno.exit(await main());
