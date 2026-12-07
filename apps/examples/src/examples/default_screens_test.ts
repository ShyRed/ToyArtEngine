/**
 * Example "default-screens" headless: the main menu is open at start and holds Ticks; once it is
 * closed, the `pause` Action opens the pause menu, which also holds Ticks offline.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { startExample } from "../example_test_world.ts";
import { defaultScreensExample } from "./default_screens.ts";

Deno.test("default-screens: the main menu at start, then pause on the pause Action", async () => {
  const test = await startExample(defaultScreensExample);
  try {
    const screens = test.game.ui.screens;
    test.step(1);
    assertEquals(screens.names, ["engine.menu.main"]);
    assert(test.game.time.holds.includes("ui.screen:engine.menu.main"), "offline it holds Ticks");

    screens.pop(); // Play closes the menu the same way
    test.step(2);
    assertEquals(screens.names, []);
    test.press("pause");
    test.step(2);
    assertEquals(screens.names, ["engine.menu.pause"]);
    assert(test.game.time.holds.includes("ui.screen:engine.menu.pause"));
  } finally {
    await test.dispose();
  }
});
