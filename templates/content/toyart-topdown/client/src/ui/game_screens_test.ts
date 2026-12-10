/**
 * Tests of the Game's menus (`game_screens.ts`): when the title shows, its options and its String
 * Table texts. The Screens themselves are the engine's and need a document; headless Games skip them.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createGame } from "@toyart/engine";
import { gameProject } from "../../toyart.project.ts";
import { gameScreensOptions, installGameScreens, showsTitle, TITLE_KEY } from "./game_screens.ts";

const STRINGS = new URL("../../content/strings/en.strings.json", import.meta.url);

Deno.test("the title shows on the start Level only, never on a page opened with ?level=", () => {
  assertEquals(showsTitle(""), true);
  assertEquals(showsTitle("?tab-guest"), true);
  assertEquals(showsTitle("?level=level.garden"), false);
});

Deno.test("the title sits over a live backdrop of the start Level; Play only closes it", () => {
  const options = gameScreensOptions(true);
  const menu = options.mainMenu;
  assert(typeof menu === "object", "a title with options");
  assertEquals(menu.titleKey, TITLE_KEY);
  assertEquals(menu.backdrop, "live");
  assertEquals(menu.onPlay?.(), undefined, "Play starts nothing: the Room joins on its own");
  assertEquals(gameScreensOptions(false).mainMenu, false);
});

Deno.test("the title and the Level's display name are in the String Table", async () => {
  const table = JSON.parse(await Deno.readTextFile(STRINGS)) as { strings: Record<string, string> };
  assertEquals(table.strings[TITLE_KEY], "Garden Gate");
  assertEquals(table.strings["level.garden"], "Toy Village");
});

Deno.test("a headless Game without a document gets no Screens", async () => {
  const game = createGame({ headless: true, project: gameProject });
  await game.start();
  try {
    assertEquals(installGameScreens(game, ""), null);
  } finally {
    game.stop();
  }
});
