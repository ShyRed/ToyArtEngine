/**
 * The closing banner (M22 contract §17) headless on the fake document: hidden while the wind-up key
 * is not found, "Thanks for playing!" on the windowsill once it is (in both languages), and gone
 * again on another Level.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { byId, startDemoUi } from "../testing/demo_ui_test_kit.ts";
import { THANKS_BANNER_ID } from "./thanks_banner.ts";

Deno.test("the banner thanks the Player on the windowsill once the wind-up key is found", async () => {
  const { game, document } = await startDemoUi({ title: false });
  try {
    const banner = byId(document, THANKS_BANNER_ID);
    const progress = game.world.resource("progress");
    progress.windupKeyFound = true;
    game.step(1);
    assert(banner.hasAttribute("hidden"), "the key was found, but this is the Tabletop");

    await game.loadLevel("level.windowsill");
    game.step(1);
    assertEquals(game.world.resource("level").current, "windowsill");
    assertEquals(banner.hasAttribute("hidden"), false);
    assertEquals(banner.getAttribute("role"), "status");
    assertEquals(banner.querySelector("h2")?.textContent, "Thanks for playing!");
    assertEquals(banner.querySelector("p")?.textContent, "You found the lost wind-up key.");

    game.ui.localization.setLocale("de");
    game.step(1);
    assertEquals(banner.querySelector("h2")?.textContent, "Danke fürs Spielen!");

    progress.windupKeyFound = false;
    game.step(1);
    assert(banner.hasAttribute("hidden"), "hidden while the key is not found");
  } finally {
    game.stop();
  }
});
