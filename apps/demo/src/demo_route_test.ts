/**
 * The Playwright route of `e2e/demo.e2e.ts`, run headless through `game.automation`: the same
 * function, so the browser test fails only for browser reasons.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { runDemoRoute } from "../e2e/demo_route.ts";
import { tabletop } from "./levels/tabletop.ts";
import { startDemo } from "./testing/demo_test_kit.ts";

Deno.test("the e2e route runs headless: dash, three gears, portal, a shelf gear", async () => {
  const game = await startDemo(tabletop);
  const result = runDemoRoute(game.automation);
  assertEquals(result.tabletopGearsAtStart, 6);
  assertEquals(result.tabletopGearsLeft, 3);
  assertEquals(result.shelfLoaded, true);
  assertEquals(result.shelfGearsAtStart, 5);
  assertEquals(result.shelfGearsLeft, 4);
  assertEquals(game.world.resource("progress").collected.size, 4);
  game.stop();
});
