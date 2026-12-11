/**
 * The default Screens options (`screens.ts`) and the texts they, the loading Screen and the HUD
 * name.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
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

Deno.test("Play only closes the title: the Game joins the glade's Room by itself", async () => {
  const menu = screensOptions("browser").mainMenu as { onPlay: () => unknown };
  assertEquals(await menu.onPlay(), undefined);
});

Deno.test("the title, the glade's name, the objective and the tips are in the String Table", async () => {
  const strings = await englishStrings();
  assertEquals(strings["game.title"], "Misty Glade");
  assertEquals(strings["level.meadow"], "Misty Glade", "the engine's level.<name> key");
  assert(strings["hud.objective.ringBell"], "hud.objective.ringBell");
  for (const tip of LOADING_TIPS.filter((key) => !key.startsWith("engine."))) {
    assert(strings[tip], tip);
  }
});
