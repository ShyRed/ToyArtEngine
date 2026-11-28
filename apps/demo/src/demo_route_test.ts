/**
 * The Playwright route of `e2e/demo.e2e.ts`, run headless over the JSON Levels: the same function,
 * so the browser test fails only for browser reasons. It crosses the portal, whose target Level
 * loads while the switch holds Ticks (M04 D10).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { type DemoRouteResult, runDemoRoute } from "../e2e/demo_route.ts";
import { playerPosition, startDemo } from "./testing/demo_test_kit.ts";

/** The route's result plus where the Player ended, for comparing two ways of stepping. */
async function routeWith(
  stepping: "stepAsync" | "automation.step",
): Promise<{ result: DemoRouteResult; end: { x: number; y: number; z: number } }> {
  const game = await startDemo();
  const automation = game.automation;
  const result = await runDemoRoute(
    stepping === "stepAsync"
      ? { ...automation, step: (ticks: number) => game.stepAsync(ticks) }
      : automation,
  );
  assertEquals(game.world.resource("progress").collected.size, 4);
  const end = { ...playerPosition(game) };
  game.stop();
  return { result, end };
}

Deno.test("the e2e route runs headless with stepAsync: dash, three gears, portal, a shelf gear", async () => {
  const { result } = await routeWith("stepAsync");
  assertEquals(result.tabletopGearsAtStart, 6);
  assertEquals(result.tabletopGearsLeft, 3);
  assertEquals(result.levelAfterPortal, { current: "shelfOne", currentId: "level.shelf-one" });
  assertEquals(result.shelfGearsAtStart, 5);
  assertEquals(result.shelfGearsLeft, 4);
});

Deno.test("stepping like the browser (one Tick at a time, waiting while Shelf 1 loads) runs the same Ticks", async () => {
  const viaStepAsync = await routeWith("stepAsync");
  const viaStep = await routeWith("automation.step");
  assertEquals(viaStep.result.loadWaits, 1, "Shelf 1 loaded while the switch held Ticks");
  assertEquals(viaStep.result, viaStepAsync.result);
  assertEquals(viaStep.end, viaStepAsync.end);
});
