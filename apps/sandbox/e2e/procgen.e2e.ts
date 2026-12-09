/**
 * The M11 procgen e2e test (contract §16, exit criteria 3 and 4; own CI shard `procgen`): the
 * built sandbox in SwiftShader Chromium with `renderer=webgl2`, like the other e2e files.
 *
 * 1. Exit 3: `level.procgen-village` (the `village.sample` Recipe on 64 m around a walled Kit Grid
 *    garden). A `PerformanceObserver` for `longtask` is installed before the page loads
 *    (`addInitScript`); from the moment the Level is live until `__toyart.generation.whenIdle()`
 *    resolves, no long task exceeds 50 ms (a timing budget of `timing_budget.ts`). The page runs
 *    with `luminanceGuard=0` (M18 §13.7): the Luminance Guard's WebGL2 readback blocks
 *    SwiftShader's main thread for 100–700 ms, which is no generation cost. The test prints the
 *    window's long tasks, those of an equally long window once generation is idle and the pool
 *    size at once (a CI job that hits its timeout never prints the failures), and the assertion
 *    repeats them. The village holds at least 10 house instances: the page runs the Entity's own
 *    Recipe (same seed and size) through `game.generation.run()` and counts the `house.*` batches
 *    (render's stats have no per-Recipe counts), and render holds at least that many instances in
 *    all. Headless, `procgen_village_test.ts` checks the same counts with the garden as an avoid
 *    shape.
 * 2. Exit 4: `level.procgen-grass` on `high`: `renderInfo().generated.visibleInstances` is 10,000,
 *    and the draw calls with the grass minus the draw calls with the Entity's `recipe` set to ""
 *    are at most 10.
 *
 * Painting Kit Pieces with real pointer drags (exit criterion 5) lives in the editor's e2e file.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Browser, Page } from "playwright";
import type {} from "@toyart/engine"; // the Window.__toyart declaration
import { baseUrl, waitUntilReady } from "./hello_scenario.ts";
import { launchSwiftShader, renderFrames } from "./sandbox_page.ts";
import { checkTimingBudget } from "./timing_budget.ts";

/** Longest main-thread task generation may cause (M11 invariant 6). */
const MAX_LONG_TASK_MS = 50;
/** Most draw calls 10,000 grass instances may add (exit criterion 4). */
const MAX_GRASS_DRAW_CALLS = 10;
const GRASS_INSTANCES = 10_000;
const MIN_HOUSES = 10;
const VIEWPORT = { width: 640, height: 360 } as const;

/** One long task as the page recorded it. */
interface LongTask {
  readonly startTime: number;
  readonly duration: number;
}

/** What the init script keeps on `window` (page side). */
interface ProcgenProbe {
  /** Every `longtask` entry since the page started. */
  readonly longTasks: LongTask[];
  /** performance.now() of the first animation frame in which `__toyart` reported ready. */
  levelStart: number | null;
}

/**
 * Runs in the page before any script: records long tasks and the moment the Level is live
 * (`__toyart.state().ready`, polled once per animation frame).
 */
function installProcgenProbe(): void {
  const probe: ProcgenProbe = { longTasks: [], levelStart: null };
  (globalThis as unknown as { __procgenProbe: ProcgenProbe }).__procgenProbe = probe;
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      probe.longTasks.push({ startTime: entry.startTime, duration: entry.duration });
    }
  }).observe({ type: "longtask", buffered: true });
  const poll = () => {
    // deno-lint-ignore no-window
    if (window.__toyart?.state().ready === true) {
      probe.levelStart = performance.now();
      return;
    }
    requestAnimationFrame(poll);
  };
  requestAnimationFrame(poll);
}

/** The long tasks that overlap `[from, to]` (page clock, ms). */
function longTasksIn(tasks: readonly LongTask[], from: number, to: number): LongTask[] {
  return tasks.filter((task) => task.startTime + task.duration >= from && task.startTime <= to);
}

/** "N long tasks in W ms: D ms at +T, ..." with T relative to `from`. */
function describeLongTasks(tasks: readonly LongTask[], from: number, to: number): string {
  const list = tasks.map((task) =>
    `${task.duration.toFixed(0)} ms at +${(task.startTime - from).toFixed(0)}`
  );
  return `${tasks.length} long tasks in ${(to - from).toFixed(0)} ms` +
    (list.length === 0 ? "" : ` (${list.join(", ")})`);
}

/** The Generation Pool's size and the CPU count the page sees. */
function poolInfo(page: Page): Promise<{ poolSize: number; cores: number }> {
  return page.evaluate(() => ({
    // deno-lint-ignore no-window
    poolSize: window.__toyart!.generation.stats().poolSize,
    cores: navigator.hardwareConcurrency,
  }));
}

/** A sandbox page with the long-task probe installed before it loads. */
async function openWithProbe(
  browser: Browser,
  query: string,
): Promise<{ page: Page; consoleErrors: string[] }> {
  const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  page.setDefaultTimeout(120_000); // SwiftShader on a CI runner compiles shaders slowly
  const consoleErrors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
  await page.addInitScript(installProcgenProbe);
  await page.goto(`${baseUrl}/?${query}`);
  await waitUntilReady(page, consoleErrors);
  return { page, consoleErrors };
}

/** `__toyart.generation.whenIdle()`, then `frames` rendered Frames. */
async function settleGeneration(page: Page, frames = 3): Promise<void> {
  // deno-lint-ignore no-window
  await page.evaluate(() => window.__toyart!.generation.whenIdle());
  await renderFrames(page, frames);
}

/** The one Entity with a `recipe` Component naming `recipe`. */
async function recipeEntity(page: Page, recipe: string): Promise<number> {
  const ids = await page.evaluate((name) => {
    // deno-lint-ignore no-window
    const t = window.__toyart!;
    return t.find({ with: ["recipe"] }).filter((id) =>
      (t.get(id, "recipe") as { recipe: string }).recipe === name
    );
  }, recipe);
  assertEquals(ids.length, 1, `Entities with recipe "${recipe}": ${ids.length}`);
  return ids[0];
}

Deno.test({
  name: "level.procgen-village: no long task over 50 ms while generating, at least 10 houses",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const browser = await launchSwiftShader();
    try {
      const { page, consoleErrors } = await openWithProbe(
        browser,
        "level=level.procgen-village&quality=low&renderer=webgl2&automation=1&ui=0&luminanceGuard=0",
      );
      // deno-lint-ignore no-window
      await page.evaluate(() => window.__toyart!.generation.whenIdle());
      const idleAt = await page.evaluate(() => performance.now());
      await page.waitForFunction(() =>
        (globalThis as unknown as { __procgenProbe: ProcgenProbe }).__procgenProbe.levelStart !==
          null
      );
      const levelStart = await page.evaluate(() =>
        (globalThis as unknown as { __procgenProbe: ProcgenProbe }).__procgenProbe.levelStart!
      );
      // The same scene once generation is idle, for the diagnostics only.
      const steadyFrom = await page.evaluate(() => performance.now());
      await page.waitForTimeout(Math.max(1_000, idleAt - levelStart));
      const steadyTo = await page.evaluate(() => performance.now());
      const probe = await page.evaluate(() =>
        (globalThis as unknown as { __procgenProbe: ProcgenProbe }).__procgenProbe
      );
      const during = longTasksIn(probe.longTasks, levelStart, idleAt);
      const steady = longTasksIn(probe.longTasks, steadyFrom, steadyTo);
      const longest = Math.max(0, ...during.map((task) => task.duration));
      const diagnostics = `generating ${describeLongTasks(during, levelStart, idleAt)}; ` +
        `idle afterwards ${describeLongTasks(steady, steadyFrom, steadyTo)}; ` +
        `pool ${JSON.stringify(await poolInfo(page))}`;
      // Printed at once: deno test prints failures only after every test, and a CI job that hits
      // its timeout never gets there.
      console.log(`level.procgen-village long tasks: ${diagnostics}`);
      checkTimingBudget({
        name: "level.procgen-village: longest task while generating",
        measuredMs: longest,
        limitMs: MAX_LONG_TASK_MS,
        detail: diagnostics,
      });

      // The houses: the Entity's own Recipe run again in the page, counted by mesh key.
      const village = await recipeEntity(page, "village.sample");
      const houses = await page.evaluate(async (id) => {
        // deno-lint-ignore no-window
        const t = window.__toyart!;
        const recipe = t.get(id, "recipe") as {
          recipe: string;
          seed: number;
          size: { x: number; y: number };
        };
        const game = (globalThis as unknown as {
          game: {
            generation: {
              run(
                recipe: string,
                options: { seed: number; input: { size: { x: number; y: number } } },
              ): Promise<{ batches: { meshKey: string; transforms: Float32Array }[] }>;
            };
          };
        }).game;
        const output = await game.generation.run(recipe.recipe, {
          seed: recipe.seed,
          input: { size: recipe.size },
        });
        return output.batches
          .filter((batch) => batch.meshKey.startsWith("house."))
          .reduce((sum, batch) => sum + batch.transforms.length / 5, 0);
      }, village);
      assert(houses >= MIN_HOUSES, `${houses} house instances`);
      await renderFrames(page, 3);
      // deno-lint-ignore no-window
      const generated = await page.evaluate(() => window.__toyart!.generation.stats());
      // Render's avoid shapes (the garden) may drop a lot or two, never most of the village.
      assert(generated.instances >= houses, `render holds ${generated.instances} instances`);
      assertEquals(consoleErrors, []);
    } finally {
      await browser.close();
    }
  },
});

Deno.test({
  name: "level.procgen-grass on high: 10,000 visible grass instances in at most 10 draw calls",
  sanitizeOps: false,
  sanitizeResources: false,
  async fn() {
    const browser = await launchSwiftShader();
    try {
      const { page, consoleErrors } = await openWithProbe(
        browser,
        "level=level.procgen-grass&quality=high&renderer=webgl2&automation=1&ui=0",
      );
      await settleGeneration(page);
      // deno-lint-ignore no-window
      const withGrass = await page.evaluate(() => window.__toyart!.renderInfo());
      assertEquals(withGrass.quality, "high");
      assertEquals(withGrass.generated.visibleInstances, GRASS_INSTANCES);

      const grass = await recipeEntity(page, "grass.field-10k");
      // deno-lint-ignore no-window
      await page.evaluate((id) => window.__toyart!.set(id, "recipe", { recipe: "" }), grass);
      await settleGeneration(page);
      // deno-lint-ignore no-window
      const without = await page.evaluate(() => window.__toyart!.renderInfo());
      assertEquals(without.generated.visibleInstances, 0);
      const added = withGrass.drawCalls - without.drawCalls;
      assert(
        added <= MAX_GRASS_DRAW_CALLS,
        `the grass adds ${added} draw calls (${withGrass.drawCalls} − ${without.drawCalls})`,
      );
      assertEquals(consoleErrors, []);
    } finally {
      await browser.close();
    }
  },
});
