/**
 * The default Screens options (`screens.ts`) and the texts they and the loading Screen name.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { levelTitleKey, MEADOW_LEVELS } from "../meadows.ts";
import { LOADING_TIPS, screensOptions, showsTitle } from "./screens.ts";

const STRINGS = new URL("../../content/strings/en.strings.json", import.meta.url);

async function englishStrings(): Promise<Record<string, string>> {
  return JSON.parse(await Deno.readTextFile(STRINGS)).strings;
}

Deno.test("the browser Game opens the title over a live backdrop; a headless Game does not", () => {
  const browser = screensOptions("browser");
  const menu = browser.mainMenu as Exclude<typeof browser.mainMenu, boolean | undefined>;
  assertEquals(menu.titleKey, "game.title");
  assertEquals(menu.backdrop, "live");
  assertEquals(screensOptions("headless").mainMenu, false);
  assertEquals(browser.loadingTips, LOADING_TIPS);
});

Deno.test("a page opened on a given Level (?level=) skips the title", () => {
  assertEquals(screensOptions("browser", "?level=level.x").mainMenu, false);
  assertEquals(showsTitle("?automation=1"), true);
  assertEquals(showsTitle("?level=level.x&automation=1"), false);
});

Deno.test("Play only closes the title: the Game joins its Room by itself", async () => {
  const menu = screensOptions("browser").mainMenu as { onPlay: () => unknown };
  assertEquals(await menu.onPlay(), undefined);
});

Deno.test("the title, every meadow's name and the Game's tips are in the String Table", async () => {
  const strings = await englishStrings();
  assert(strings["game.title"], "game.title");
  for (const level of MEADOW_LEVELS) {
    assertEquals(levelTitleKey(level), level, "the engine's level.<name> key");
    assert(strings[levelTitleKey(level)], level);
  }
  assertEquals(strings["level.meadow-1"], "Mushroom Meadow 1");
  for (const tip of LOADING_TIPS.filter((key) => !key.startsWith("engine."))) {
    assert(strings[tip], tip);
  }
});

Deno.test("a Room's Level key names the same meadow as its Asset ID", () => {
  assertEquals(levelTitleKey("meadow-2"), "level.meadow-2");
  assertEquals(levelTitleKey("level.meadow-2"), "level.meadow-2");
});
