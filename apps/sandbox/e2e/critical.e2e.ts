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
 * 3. Live terrain change: once both pages applied their generated content, page A previews
 *    `terrain.amplitude` (what the editor's Generation section sends); page B's socket receives the
 *    new `CriticalData` within 1 s of A's socket sending `CriticalParams` (§10.4 budget), and B
 *    then shows the new revision with changed heights.
 * 4. Cosmetic change: page A changes a cosmetic override of its working setting; A regenerates its
 *    meadow (generation stats), B's revision and generation stats stay unchanged.
 *
 * Needs the .NET SDK (`global.json`) besides Playwright's Chromium.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Browser, BrowserContext } from "playwright";
import { findFreePort } from "../../../tools/server/smoke_checks.ts";
import { type NetTrace, traceNet, traceSocketCloses } from "./net_trace.ts";
import { nextFrame, tapFrames } from "./realtime_frames.ts";
import { launchSwiftShader } from "./sandbox_page.ts";
import { createTempRoots, type DevHost, startDevHost, startVite } from "./server_harness.ts";
import { openRoomsPage, type RoomsPage, waitForRoom } from "./rooms_page.ts";
import type { Page } from "playwright";

const YARD = "level.critical-yard";
const QUERY = `level=${YARD}&quality=low&renderer=webgl2`;
const RECIPE = "yard.sample";
const SEED = 7;
/** Exit criterion 5: every client receives a critical change within this many ms. */
const LIVE_BUDGET_MS = 1_000;
/** B applies the received change within this many ms (a SwiftShader page may be starved). */
const APPLY_TIMEOUT_MS = 10_000;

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
 * Step 3: a critical change on A reaches B within the budget. Both pages settle first, so the
 * measurement does not overlap B's one-time first build of its generated content. "Every client
 * the new `CriticalData` within 1 s" (M12 §10.4) is measured on the wire, as `world_edits.e2e.ts`
 * measures its Kit Piece: from A's socket sending `CriticalParams` to B's socket receiving the new
 * revision, which covers the server's debounce, regeneration and delivery. B's page applying it
 * gets {@link APPLY_TIMEOUT_MS}: two SwiftShader pages share the runner's CPU, and a page busy in a
 * long task (or starved of Frames) takes the message late. Both times are logged.
 */
async function liveTerrainChange(a: Page, b: Page): Promise<void> {
  await settle(a);
  await settle(b);
  const before = (await criticalSummary(b))!;
  const sent = nextFrame(a, "sent", (message) => message.type === "CriticalParams");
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
  const wireMs = (await received).at - (await sent).at;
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
    `critical: A's CriticalParams to B's CriticalData ${wireMs} ms; B applied it ${appliedMs} ms after the preview call`,
  );
  const result = await preview;
  assert(result.ok, `preview refused: ${JSON.stringify(result)}`);
  const after = (await criticalSummary(b))!;
  assert(JSON.stringify(after.heights) !== JSON.stringify(before.heights), "heights changed");
  assert(
    wireMs <= LIVE_BUDGET_MS,
    `B's socket received the change ${wireMs} ms after A's socket sent it (budget ${LIVE_BUDGET_MS} ms)`,
  );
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
    const pages: RoomsPage[] = [];
    try {
      host = await startDevHost(roots, `http://localhost:${vitePort}`);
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
      await liveTerrainChange(a.page, b.page);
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
      for (const page of pages) await page.context.close().catch(() => {});
      await browser?.close();
      await host?.stop();
      await vite.close();
      await roots.remove();
    }
  },
});
