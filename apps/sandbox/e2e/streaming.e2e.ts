/**
 * Streaming end to end (M13 contract §19.1 row 2; own CI shard `streaming`): one DevHost in
 * Development on a temp copy of the sandbox content (with the sandbox Vite dev server, as
 * `critical.e2e.ts` starts them). One tab-scoped guest opens the sandbox Open World
 * (`level.open-world`). Then:
 *
 * 1. Fly: the Player Character flies along +x at 50 m/s for 60 s (its transform written every
 *    animation frame; the Streaming Rings and Recenters follow it). Afterwards
 *    `activation.overBudgetFrames` is 0 and `activation.p95Ms` ≤ 16; at least one Chunk was
 *    generated, with `generation.p95Ms` ≤ 128 (a gross-regression
 *    guard: headless SwiftShader competes with the workers for the CPU; the strict 2 ms activation and 8 ms generation maxima are the manual
 *    `probe:streaming`, §19.2). The two p95 limits are timing budgets (`timing_budget.ts`); the
 *    rest is asserted. The stats, `generation.maxMs` and `warmMaxMs` included, are printed.
 * 2. Stall: in a fresh area the Chunk east of the Player's Chunk is withheld
 *    (`openWorld.withhold`). Pushing the character past the shared border for 1 s keeps it inside
 *    its own Chunk (soft wall, 0.05 m), above the ground it stood on, counts a stall and shows the
 *    loading hint (`[data-toyart-loading-hint]`, after 300 ms). Releasing the withhold builds the
 *    Chunk; the hold ends and the hint hides.
 *
 * Needs the .NET SDK (`global.json`) besides Playwright's Chromium.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Browser, BrowserContext, Page } from "playwright";
import { findFreePort } from "../../../tools/server/smoke_checks.ts";
import { type NetTrace, traceNet, traceSocketCloses } from "./net_trace.ts";
import {
  chunkInfo,
  type ChunkKeyData,
  chunkKeyOf,
  OPEN_WORLD_QUERY,
  type OpenWorldGlobals,
  openWorldStats,
  ownPosition,
  settle,
  startFlying,
  stopFlying,
  waitForOpenWorld,
} from "./open_world_page.ts";
import { launchSwiftShader } from "./sandbox_page.ts";
import { CI_ACTIVATION_P95_MS, CI_GENERATION_P95_MS } from "../perf/streaming_criteria.ts";
import { createTempRoots, type DevHost, startDevHost, startVite } from "./server_harness.ts";
import { openRoomsPage, type RoomsPage, waitForRoom } from "./rooms_page.ts";
import { checkTimingBudget } from "./timing_budget.ts";

/** Flight speed, m/s (M13 exit criterion 2). */
const FLY_SPEED = 50;
/** Flight time on CI, ms (the probe flies 5 minutes). */
const FLY_MS = 60_000;
/** The fresh area of the stall check: far from the flight path. */
const STALL_AREA = { x: -3_000, z: 2_000 };
/** The server's default `Realtime:Validation:TeleportCooldown`, ms (M10). */
const TELEPORT_COOLDOWN_MS = 1_000;
/** The soft wall keeps held Entities this far inside the border, m (§8.5). */
const HOLD_INSET_M = 0.05;

const traces: NetTrace[] = [];

async function setupPage(context: BrowserContext): Promise<void> {
  context.on("page", (page) => traces.push(traceNet(page, `page ${traces.length + 1}`)));
  await traceSocketCloses(context);
}

/** Step 1. */
async function fly(page: Page): Promise<void> {
  await startFlying(page, FLY_SPEED);
  await page.waitForTimeout(FLY_MS);
  const flown = await stopFlying(page);
  const stats = await openWorldStats(page);
  console.log(`streaming: flew ${flown.toFixed(0)} m; stats ${JSON.stringify(stats)}`);
  assert(flown >= FLY_SPEED * FLY_MS / 1000 * 0.9, `flew only ${flown} m`);
  console.log(
    `streaming: generation maxMs ${stats.generation.maxMs}, warmMaxMs ${stats.generation.warmMaxMs} (reported, not gated on CI)`,
  );
  // Deterministic: the scheduler started no unit over its budget, and Chunks were generated.
  assertEquals(stats.activation.overBudgetFrames, 0, "Frames that started a unit over budget");
  assert(stats.generation.jobs > 0, "no Chunk was generated during the flight");
  // The p95 times are wall time on a CPU shared with SwiftShader: timing budgets.
  checkTimingBudget({
    name: "streaming activation p95 per Frame",
    measuredMs: stats.activation.p95Ms,
    limitMs: CI_ACTIVATION_P95_MS,
  });
  checkTimingBudget({
    name: "streaming generation p95 per Chunk",
    measuredMs: stats.generation.p95Ms,
    limitMs: CI_GENERATION_P95_MS,
    detail: `${stats.generation.jobs} jobs, maxMs ${stats.generation.maxMs}`,
  });
  assert(stats.recenters >= 2, `a 3 km flight Recenters (${stats.recenters})`);
}

/** Writes the character's transform to `x` every animation frame for `ms`. */
function pushPast(page: Page, x: number, y: number, z: number, ms: number): Promise<void> {
  return page.evaluate(([px, py, pz, duration]) =>
    new Promise<void>((resolve) => {
      const toyart = (globalThis as unknown as OpenWorldGlobals).__toyart!;
      const [id] = toyart.find({ with: ["playerInput", "transform", "characterController"] });
      const end = performance.now() + duration;
      const push = () => {
        toyart.set(id, "transform", { position: { x: px, y: py, z: pz } });
        if (performance.now() < end) requestAnimationFrame(push);
        else resolve();
      };
      requestAnimationFrame(push);
    }), [x, y, z, ms] as const);
}

/** Waits for `ticks` local Ticks. */
async function waitTicks(page: Page, ticks: number): Promise<void> {
  const start = await page.evaluate(() =>
    (globalThis as unknown as OpenWorldGlobals).__toyart!.state().tick
  );
  await page.waitForFunction(
    (until) => (globalThis as unknown as OpenWorldGlobals).__toyart!.state().tick >= until,
    start + ticks,
  );
}

/**
 * Wait until the own Player Character stops falling: its height changes by less than 1 cm over 15
 * Ticks. Waits in simulated time, since a slow software renderer stretches a fall past any fixed
 * wall-clock wait (CI read the height 1.8 m above the ground after 3 s).
 */
async function waitLanded(page: Page): Promise<void> {
  const deadline = Date.now() + 30_000;
  let previous = (await ownPosition(page)).y;
  while (Date.now() < deadline) {
    await waitTicks(page, 15);
    const y = (await ownPosition(page)).y;
    if (Math.abs(y - previous) < 0.01) return;
    previous = y;
  }
  throw new Error(`still falling at y ${previous} after 30 s`);
}

/** Step 2. */
async function stall(page: Page): Promise<void> {
  const home = chunkKeyOf(STALL_AREA);
  const east: ChunkKeyData = { x: home.x + 1, z: home.z };
  const setWithhold = (on: boolean) =>
    page.evaluate(
      ([key, value]) =>
        (globalThis as unknown as OpenWorldGlobals).__toyart!.openWorld!.withhold(key, value),
      [east, on] as const,
    );
  await setWithhold(true);
  // The flight's transform writes reach the server as client teleports; the server accepts one
  // teleport per `Realtime:Validation:TeleportCooldown` (1 s) and corrects the next one back.
  await page.waitForTimeout(TELEPORT_COOLDOWN_MS + 500);
  const border = (home.x + 1) * 64;
  await page.evaluate(
    (position) =>
      (globalThis as unknown as OpenWorldGlobals).__toyart!.openWorld!.teleport(position),
    { x: border - 4, y: 30, z: home.z * 64 + 32 },
  );
  await page.waitForFunction(
    (key) => (globalThis as unknown as OpenWorldGlobals).__toyart!.openWorld!.chunk(key)?.colliders,
    home,
    { timeout: 60_000 },
  );
  await waitLanded(page);
  const before = await ownPosition(page);
  const stallsBefore = (await openWorldStats(page)).stalls;
  const hint = page.locator("[data-toyart-loading-hint]");
  const pushing = pushPast(page, border + 1, before.y, before.z, 1_500);
  // The hold lasts while the Chunk is withheld: the limit only guards against a hang (ADR 0136).
  await hint.waitFor({ state: "visible", timeout: 60_000 });
  await pushing;
  await waitTicks(page, 3);
  const held = await ownPosition(page);
  const stats = await openWorldStats(page);
  assert(held.x <= border - HOLD_INSET_M + 1e-3, `held at x ${held.x}, border ${border}`);
  assert(held.y >= before.y - 0.3, `fell from y ${before.y} to ${held.y}`);
  assert(stats.stalls > stallsBefore, `stalls ${stallsBefore} → ${stats.stalls}`);
  const eastInfo = await chunkInfo(page, east);
  assert(eastInfo === null || !eastInfo.colliders, `withheld Chunk ${JSON.stringify(eastInfo)}`);

  await setWithhold(false);
  await page.waitForFunction(
    (key) => (globalThis as unknown as OpenWorldGlobals).__toyart!.openWorld!.chunk(key)?.colliders,
    east,
    { timeout: 60_000 },
  );
  await page.waitForFunction(
    () => !(globalThis as unknown as OpenWorldGlobals).__toyart!.openWorld!.stats().holding,
  );
  await hint.waitFor({ state: "hidden", timeout: 60_000 });
}

Deno.test({
  name: "Streaming: 50 m/s flight within the activation budget, stall hold and loading hint",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const roots = await createTempRoots();
    const vitePort = findFreePort();
    const vite = await startVite(roots.content, vitePort);
    let host: DevHost | null = null;
    let browser: Browser | null = null;
    let page: RoomsPage | null = null;
    try {
      host = await startDevHost(roots, `http://localhost:${vitePort}`);
      browser = await launchSwiftShader();
      page = await openRoomsPage(browser, `${host.origin}/?${OPEN_WORLD_QUERY}#tab-guest`, {
        setup: setupPage,
      });
      await waitForRoom(page.page, 60_000);
      await waitForOpenWorld(page.page);
      await settle(page.page);
      await fly(page.page);
      await stall(page.page);
      assertEquals(page.consoleErrors.filter((text) => !/Failed to load resource/.test(text)), []);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      const trace = traces.map((entry) => entry.summary()).join("\n");
      throw new Error(`${reason}\n${trace}\n--- DevHost output ---\n${host?.log.join("") ?? ""}`);
    } finally {
      await page?.context.close().catch(() => {});
      await browser?.close();
      await host?.stop();
      await vite.close();
      await roots.remove();
    }
  },
});
