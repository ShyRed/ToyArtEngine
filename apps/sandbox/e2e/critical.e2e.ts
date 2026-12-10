/**
 * Critical Generators end to end (M12 contract §18.1 rows 4 and 5, §15.1; own CI shard
 * `critical`): one DevHost in Development on a temp copy of the sandbox content (with the sandbox
 * Vite dev server, as `authority.e2e.ts` starts them). Two tab-scoped guests open
 * `level.critical-yard`, whose Level Recipe `yard.sample` has critical steps, and quick join one
 * Room. Then:
 *
 * 1. Both pages get the Level's Critical Data (`__toyart.critical.whenReady()`, revision ≥ 1) and
 *    its runtime colliders: a heightfield, tree capsules and wall boxes.
 * 2. Walks and collides: page A's Player Character walks for 2 s and stands on the terrain (feet
 *    within 0.3 m of `critical.heightAt`); rays hit a tree's capsule from above and from the side.
 * 3. Live terrain change: a protocol-level observer (`createRealtimeClient` in this process) joins
 *    the pages' Room; once both pages applied their generated content, page A previews
 *    `terrain.amplitude` (what the editor's Generation section sends); the observer receives the
 *    new `CriticalData` within 1 s of A's socket sending `CriticalParams` (§10.4 budget, a timing
 *    budget of `timing_budget.ts`), and page B then shows the new revision with changed heights.
 * 4. Cosmetic change: page A changes a cosmetic override of its working setting; A regenerates its
 *    meadow (generation stats), B's revision and generation stats stay unchanged.
 *
 * Needs the .NET SDK (`global.json`) besides Playwright's Chromium. The DevHost's log lines carry
 * UTC timestamps, so a failure report shows when the server regenerated against the logged times.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Browser, BrowserContext } from "playwright";
import type { RealtimeClient } from "@toyart/net";
import { createRealtimeClient } from "@toyart/net/realtime";
import { findFreePort } from "../../../tools/server/smoke_checks.ts";
import { createSoakAdminApi } from "../../../tools/soak/soak_sampler.ts";
import { type NetTrace, traceNet, traceSocketCloses } from "./net_trace.ts";
import { nextFrame, tapFrames } from "./realtime_frames.ts";
import { launchSwiftShader } from "./sandbox_page.ts";
import {
  createTempRoots,
  type DevHost,
  guestToken,
  startDevHost,
  startVite,
} from "./server_harness.ts";
import { openRoomsPage, type RoomsPage, roomState, waitForRoom } from "./rooms_page.ts";
import { checkTimingBudget } from "./timing_budget.ts";
import type { Page } from "playwright";

const YARD = "level.critical-yard";
const QUERY = `level=${YARD}&quality=low&renderer=webgl2`;
const RECIPE = "yard.sample";
const SEED = 7;
/** Exit criterion 5: every client receives a critical change within this many ms. */
const LIVE_BUDGET_MS = 1_000;
/** B applies the received change within this many ms (a SwiftShader page may be starved). */
const APPLY_TIMEOUT_MS = 10_000;
/** The observer waits at most this long for the new revision, ms. */
const OBSERVE_TIMEOUT_MS = 10_000;
/** The Admin API Key the test reads the Room's Tick times with. */
const ADMIN_KEY = "critical-e2e-".padEnd(48, "k");
/**
 * The DevHost's extra configuration: UTC timestamps on its log lines (options of the simple console
 * formatter) and the Admin API Key.
 */
const HOST_ENV = {
  Logging__Console__FormatterOptions__TimestampFormat: "HH:mm:ss.fff ",
  Logging__Console__FormatterOptions__UseUtcTimestamp: "true",
  TOYART__ADMIN__APIKEYS__0__NAME: "critical-e2e",
  TOYART__ADMIN__APIKEYS__0__KEY: ADMIN_KEY,
} as const;

/** Realtime traces of every page, printed when the test fails. */
const traces: NetTrace[] = [];

async function setupPage(context: BrowserContext): Promise<void> {
  context.on("page", (page) => {
    traces.push(traceNet(page, `page ${traces.length + 1}`));
    tapFrames(page);
  });
  await traceSocketCloses(context);
}

/** `__toyart.critical.current()` on the page (revision, heights, ...), or null. */
function criticalSummary(
  page: Page,
): Promise<{ revision: number; heights: number[] | null; outputs: string[] } | null> {
  // deno-lint-ignore no-window
  return page.evaluate(() => window.__toyart!.critical.current() as never);
}

/** Step 1: both pages have Critical Data with colliders. */
async function waitForCriticalData(pages: readonly RoomsPage[]): Promise<void> {
  for (const { page } of pages) {
    // deno-lint-ignore no-window
    await page.evaluate(() => window.__toyart!.critical.whenReady());
    const summary = await criticalSummary(page);
    assert(summary !== null && summary.revision >= 1, `Critical Data: ${JSON.stringify(summary)}`);
    assertEquals(summary.outputs, ["layout", "terrain", "placements"]);
    const kinds = await page.evaluate(() =>
      // deno-lint-ignore no-window
      window.__toyart!.critical.colliders().map((c) => c.kind)
    );
    assert(kinds.includes("heightfield"), `colliders ${kinds}`);
    assert(kinds.includes("capsule"), "tree proxies");
    assert(kinds.includes("box"), "walls and chests");
  }
}

/** Step 2: A walks on the terrain; a tree's capsule blocks rays. */
async function walksAndCollides(page: Page): Promise<void> {
  await page.evaluate(() => {
    // deno-lint-ignore no-window
    window.__toyart!.input.setAxis("move", { x: 0.3, y: 1 }, { ticks: 120 });
  });
  await page.waitForTimeout(2_500);
  const standing = await page.evaluate(() => {
    // deno-lint-ignore no-window
    const toyart = window.__toyart!;
    const [id] = toyart.find({ with: ["playerInput", "transform", "characterController"] });
    const { position } = toyart.get(id, "transform") as {
      position: { x: number; y: number; z: number };
    };
    const { height } = toyart.get(id, "characterController") as { height: number };
    return {
      feet: position.y - height / 2,
      ground: toyart.critical.heightAt(position.x, position.z),
    };
  });
  assert(standing.ground !== null, "the character is inside the Level's Chunk");
  assert(
    Math.abs(standing.feet - standing.ground) <= 0.3,
    `feet at ${standing.feet}, terrain at ${standing.ground}`,
  );
  const hits = await page.evaluate(() => {
    // deno-lint-ignore no-window
    const toyart = window.__toyart!;
    const tree = toyart.critical.colliders().find((c) => c.kind === "capsule")!;
    const physics = (globalThis as unknown as {
      game: {
        physics: {
          raycast(
            o: { x: number; y: number; z: number },
            d: { x: number; y: number; z: number },
            max: number,
          ): { point: { x: number; y: number; z: number } } | null;
        };
      };
    }).game.physics;
    // A RaycastHit is reused by the next raycast: copy each point before the next query.
    const copy = (hit: { point: { x: number; y: number; z: number } } | null) =>
      hit === null ? null : { ...hit.point };
    const top = copy(physics.raycast(
      { x: tree.center.x, y: tree.center.y + 10, z: tree.center.z },
      { x: 0, y: -1, z: 0 },
      20,
    ));
    const side = copy(physics.raycast(
      { x: tree.center.x - 2, y: tree.center.y, z: tree.center.z },
      { x: 1, y: 0, z: 0 },
      4,
    ));
    return { tree, top, side };
  });
  const { tree } = hits;
  assert(
    hits.top !== null && Math.abs(hits.top.y - (tree.center.y + tree.size.y / 2)) < 0.05,
    `ray from above: ${JSON.stringify(hits)}`,
  );
  assert(
    hits.side !== null && Math.abs(hits.side.x - (tree.center.x - tree.size.x / 2)) < 0.05,
    `ray from the side: ${JSON.stringify(hits)}`,
  );
}

/**
 * Waits until `page` has applied every generation result and rendered two Frames with them. A
 * page that joined a few seconds ago may still be booting its Generation Pool workers; its first
 * dressing results then build every toy mesh and compile their shaders in one long main-thread
 * task (over 1 s on SwiftShader), which would stall any measurement that overlaps it.
 */
async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    // deno-lint-ignore no-window
    await window.__toyart!.generation.whenIdle();
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    );
  });
}

/**
 * Step 3's observer: a guest Room member over Deno's `WebSocket`, quick joined to the pages' Room
 * (`roomId`). It renders nothing, so it takes every message as the server delivers it.
 */
async function joinObserver(origin: string, roomId: string): Promise<RealtimeClient> {
  const token = await guestToken(origin);
  const observer = createRealtimeClient({ serverUrl: origin, accessToken: () => token });
  try {
    await observer.connect();
    const joined = await observer.quickJoin(YARD);
    assertEquals(joined.info.roomId, roomId, "the observer joins the pages' Room");
  } catch (error) {
    observer.close();
    throw error;
  }
  return observer;
}

/** When (`Date.now()`) the observer receives a `CriticalData` newer than `revision`. */
function nextCriticalData(observer: RealtimeClient, revision: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      off();
      reject(new Error(`the observer got no CriticalData within ${OBSERVE_TIMEOUT_MS} ms`));
    }, OBSERVE_TIMEOUT_MS);
    const off = observer.on("CriticalData", (data) => {
      if (data.revision <= revision) return;
      const at = Date.now();
      off();
      clearTimeout(timer);
      resolve(at);
    });
  });
}

/**
 * Step 3: a critical change on A reaches every client within the budget. Both pages settle first,
 * so the measurement does not overlap B's one-time first build of its generated content. "Every
 * client the new `CriticalData` within 1 s" (M12 §10.4) covers the server's debounce, regeneration
 * and delivery; it runs from A's socket sending `CriticalParams` to the observer receiving the new
 * revision. B's socket is no clock for it: Playwright reports a received frame when B's main thread
 * handles it, and on CI a SwiftShader page sat 1.7 s in one task while the server kept sending
 * (1950 ms measured, with 16.5 ms of regeneration in the DevHost log). B's page gets
 * {@link APPLY_TIMEOUT_MS} to apply it. Every time is logged, with the Room's Tick times over its
 * last 600 Ticks (`roomTicks`, from the Admin API), so a slow server shows next to a slow page.
 */
async function liveTerrainChange(
  a: Page,
  b: Page,
  observer: RealtimeClient,
  roomTicks: () => Promise<string>,
): Promise<void> {
  await settle(a);
  await settle(b);
  const before = (await criticalSummary(b))!;
  const sent = nextFrame(a, "sent", (message) => message.type === "CriticalParams");
  const observed = nextCriticalData(observer, before.revision);
  const received = nextFrame(
    b,
    "received",
    (message) => message.type === "CriticalData" && message.data.revision > before.revision,
  );
  const started = Date.now();
  const preview = a.evaluate(
    // deno-lint-ignore no-window
    (setting) => window.__toyart!.critical.preview(setting),
    { name: RECIPE, seed: SEED, overrides: { "terrain.amplitude": 10 } },
  );
  const sentAt = (await sent).at;
  const wireMs = (await observed) - sentAt;
  const pageMs = (await received).at - sentAt;
  await b.waitForFunction(
    (revision) => {
      // deno-lint-ignore no-window
      const current = window.__toyart!.critical.current();
      return current !== null && current.revision > revision;
    },
    before.revision,
    { polling: 16, timeout: APPLY_TIMEOUT_MS },
  );
  const appliedMs = Date.now() - started;
  console.log(
    `critical: A's CriticalParams sent at ${new Date(sentAt).toISOString()}; ` +
      `the observer got the CriticalData ${wireMs} ms later, B's page ${pageMs} ms later; ` +
      `B applied it ${appliedMs} ms after the preview call; ${await roomTicks()}`,
  );
  const result = await preview;
  assert(result.ok, `preview refused: ${JSON.stringify(result)}`);
  const after = (await criticalSummary(b))!;
  assert(JSON.stringify(after.heights) !== JSON.stringify(before.heights), "heights changed");
  // Deterministic above: the observer received a newer revision and B applied it with changed
  // heights. How long the wire took is a timing budget.
  checkTimingBudget({
    name: "critical change from A's socket to the observer",
    measuredMs: wireMs,
    limitMs: LIVE_BUDGET_MS,
    detail: `B's page ${pageMs} ms, B applied ${appliedMs} ms after the preview call`,
  });
}

/** Step 4: a cosmetic override regenerates A's meadow only. */
async function cosmeticChange(a: Page, b: Page): Promise<void> {
  const stats = (page: Page) =>
    page.evaluate(() => ({
      // deno-lint-ignore no-window
      applied: window.__toyart!.generation.stats().applied,
      // deno-lint-ignore no-window
      revision: window.__toyart!.critical.stats().revision,
    }));
  // deno-lint-ignore no-window
  await a.evaluate(() => window.__toyart!.generation.whenIdle());
  // deno-lint-ignore no-window
  await b.evaluate(() => window.__toyart!.generation.whenIdle());
  const beforeA = await stats(a);
  const beforeB = await stats(b);
  await a.evaluate(
    // deno-lint-ignore no-window
    (setting) => window.__toyart!.critical.setWorking(setting),
    { name: RECIPE, seed: SEED, overrides: { "terrain.amplitude": 10, "grass.density": 0.3 } },
  );
  await a.waitForFunction(
    // deno-lint-ignore no-window
    (applied) => window.__toyart!.generation.stats().applied > applied,
    beforeA.applied,
    { timeout: 10_000 },
  );
  assertEquals((await stats(a)).revision, beforeA.revision, "no regeneration on the server");
  await b.waitForTimeout(1_500);
  assertEquals(await stats(b), beforeB, "B is untouched by A's cosmetic change");
}

Deno.test({
  name: "Critical Generators: Critical Data, walking and colliding, live and cosmetic changes",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const roots = await createTempRoots();
    const vitePort = findFreePort();
    const vite = await startVite(roots.content, vitePort);
    let host: DevHost | null = null;
    let browser: Browser | null = null;
    let observer: RealtimeClient | null = null;
    const pages: RoomsPage[] = [];
    try {
      host = await startDevHost(roots, `http://localhost:${vitePort}`, HOST_ENV);
      browser = await launchSwiftShader();
      for (let i = 0; i < 2; i++) {
        const page = await openRoomsPage(browser, `${host.origin}/?${QUERY}#tab-guest`, {
          setup: setupPage,
        });
        pages.push(page);
        await waitForRoom(page.page, 60_000);
      }
      const [a, b] = pages;
      await waitForCriticalData(pages);
      await walksAndCollides(a.page);
      const roomId = (await roomState(a.page)).roomId!;
      observer = await joinObserver(host.origin, roomId);
      const admin = createSoakAdminApi(host.origin, ADMIN_KEY);
      const roomTicks = async () => {
        const tick = await admin.room(roomId).then((room) => room.tick, () => null);
        return tick === null
          ? "no Room Tick times from the Admin API"
          : `Room Ticks mean ${tick.meanMs.toFixed(1)} ms, p95 ${tick.p95Ms.toFixed(1)} ms, ` +
            `max ${tick.maxMs.toFixed(1)} ms`;
      };
      await liveTerrainChange(a.page, b.page, observer, roomTicks);
      await cosmeticChange(a.page, b.page);
      for (const page of pages) {
        assertEquals(
          page.consoleErrors.filter((text) => !/Failed to load resource/.test(text)),
          [],
        );
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      const trace = traces.map((entry) => entry.summary()).join("\n");
      throw new Error(`${reason}\n${trace}\n--- DevHost output ---\n${host?.log.join("") ?? ""}`);
    } finally {
      observer?.close();
      for (const page of pages) await page.context.close().catch(() => {});
      await browser?.close();
      await host?.stop();
      await vite.close();
      await roots.remove();
    }
  },
});
