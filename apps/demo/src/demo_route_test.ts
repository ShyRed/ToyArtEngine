/**
 * The Playwright route of `e2e/demo.e2e.ts`, run headless over the JSON Levels: the same function,
 * so the browser test fails only for browser reasons. It crosses the portal, whose target Level
 * loads while the switch holds Ticks (M04 D10).
 *
 * Whether Shelf 1's documents finish loading before the switch Tick or only while the switch holds
 * Ticks depends on I/O timing, so the comparison test fixes it both ways (a preload, or a source
 * that blocks until the hold is seen) and asserts the route runs the same Ticks either way.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import {
  type AssetSource,
  createGame,
  type HeadlessGame,
  httpAssetSource,
  projectContentUrl,
} from "@toyart/engine";
import { demoProject } from "../toyart.project.ts";
import { type DemoRouteResult, runDemoRoute } from "../e2e/demo_route.ts";
import { playerPosition, startDemo } from "./testing/demo_test_kit.ts";

/** How the route steps: `game.stepAsync`, or `automation.step` with the route's own waiting. */
type Stepping = "stepAsync" | "automation.step";

/**
 * When Shelf 1's documents finish loading: before the portal's switch Tick (preloaded), or only
 * after the switch started holding Ticks (the source blocks until then).
 */
type ShelfLoad = "beforeTheSwitch" | "whileTicksHold";

/**
 * The demo's content source (as `createGame({ project })` makes it), whose fetches wait for
 * `open()` once `close()` was called.
 */
function gatedContentSource(): { source: AssetSource; close(): void; open(): void } {
  const inner = httpAssetSource(projectContentUrl(demoProject).href);
  let gate: Promise<void> | null = null;
  let openGate = (): void => {};
  return {
    source: {
      description: `gated ${inner.description}`,
      async fetch(file: string): Promise<ArrayBuffer> {
        if (gate !== null) await gate;
        return await inner.fetch(file);
      },
    },
    close(): void {
      gate = new Promise((resolve) => openGate = resolve);
    },
    open(): void {
      openGate();
    },
  };
}

/** Load Shelf 1's document and every dependency now; the returned function releases them. */
async function preloadShelfOne(game: HeadlessGame): Promise<() => void> {
  const assets = game.world.resource("assets");
  const ids = ["level.shelf-one", ...assets.dependencies("level.shelf-one", { transitive: true })];
  const group = await assets.preload(ids);
  return () => group.release();
}

/** The route's result, where the Player ended and the State Hash, for comparing runs. */
async function routeWith(
  stepping: Stepping,
  shelfLoad: ShelfLoad,
): Promise<{ result: DemoRouteResult; end: { x: number; y: number; z: number }; hash: number }> {
  const content = gatedContentSource();
  const game = createGame({
    headless: true,
    project: demoProject,
    level: "level.tabletop",
    assets: { source: content.source },
  });
  await game.start();
  const automation = await game.loadAutomation();
  const releaseShelf = shelfLoad === "beforeTheSwitch" ? await preloadShelfOne(game) : null;
  content.close(); // nothing the Tabletop needs is fetched any more; Shelf 1 waits for open()
  if (releaseShelf !== null) content.open();
  const level = game.world.resource("level");
  const step = stepping === "stepAsync"
    ? (ticks: number) => game.stepAsync(ticks)
    : (ticks: number) => automation.step(ticks);
  const result = await runDemoRoute({
    ...automation,
    async step(ticks: number): Promise<void> {
      await step(ticks);
      // The route sees the hold first (it checks right after this returns), then the load goes on.
      if (level.phase === "loading") setTimeout(() => content.open(), 0);
    },
  });
  assertEquals(game.world.resource("progress").collected.size, 4);
  const end = { ...playerPosition(game) };
  const hash = game.stateHash();
  releaseShelf?.();
  game.stop();
  return { result, end, hash };
}

Deno.test("the e2e route runs headless with stepAsync: dash, three gears, portal, a shelf gear", async () => {
  const game = await startDemo();
  const result = await runDemoRoute({
    ...(await game.loadAutomation()),
    step: (ticks: number) => game.stepAsync(ticks),
  });
  game.stop();
  assertEquals(result.tabletopGearsAtStart, 6);
  assertEquals(result.tabletopGearsLeft, 3);
  assertEquals(result.levelAfterPortal, { current: "shelfOne", currentId: "level.shelf-one" });
  assertEquals(result.shelfGearsAtStart, 5);
  assertEquals(result.shelfGearsLeft, 4);
});

Deno.test("the route runs the same Ticks whether Shelf 1 loads before the switch or while Ticks hold, with either stepping", async () => {
  const reference = await routeWith("stepAsync", "beforeTheSwitch");
  const { loadWaits: referenceWaits, ...referenceRoute } = reference.result;
  assertEquals(referenceWaits, 0, "Shelf 1 was loaded before the switch Tick: no hold");
  for (const stepping of ["stepAsync", "automation.step"] as const) {
    for (const shelfLoad of ["beforeTheSwitch", "whileTicksHold"] as const) {
      const run = await routeWith(stepping, shelfLoad);
      const { loadWaits, ...route } = run.result;
      const what = `${stepping}, Shelf 1 loaded ${shelfLoad}`;
      assertEquals(loadWaits, shelfLoad === "whileTicksHold" ? 1 : 0, `${what}: load waits`);
      assertEquals(route, referenceRoute, `${what}: the route`);
      assertEquals(run.end, reference.end, `${what}: where the Player ended`);
      assertEquals(run.hash, reference.hash, `${what}: the State Hash`);
    }
  }
});
