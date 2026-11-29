/**
 * The pause menu (M05 contract §16.7) headless on the fake document: `pause` opens it over the
 * running Game (Binding Context, Tick Hold), keyboard / gamepad style
 * navigation through every item, the Graphics stepper writing Local Settings (it replaces the M03
 * Quality `<select>`), German through the Language stepper, the read-only Controls list, Resume,
 * and Back to title.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import {
  byId,
  focusedItem,
  screenRoot,
  startDemoUi,
  stepperValue,
  tap,
  tapTimes,
} from "../testing/demo_ui_test_kit.ts";
import { CONTROLS_LIST, PAUSE_MENU } from "./pause_menu.ts";
import { TITLE_SCREEN } from "./title_screen.ts";

/** Starts the demo past the title (Play pressed), so the next `pause` opens the menu. */
async function playing(options: Parameters<typeof startDemoUi>[0] = {}) {
  const demo = await startDemoUi(options);
  tap(demo.game, "menuConfirm"); // Play
  assertEquals(demo.game.ui.screens.names, []);
  return demo;
}

Deno.test("pause opens the menu: menu context, Tick Hold, Resume focused, Ticks stop", async () => {
  const { game, document } = await playing();
  try {
    tap(game, "pause");
    assertEquals(game.ui.screens.names, [PAUSE_MENU]);
    assertEquals(game.input.contexts.stack, ["gameplay", "menu"]);
    assert(game.time.holds.includes(`ui.screen:${PAUSE_MENU}`));
    assertEquals(focusedItem(document), "Resume");
    const tick = game.time.tick;
    game.advance(0.25);
    assertEquals(game.time.tick, tick, "the menu holds Ticks");
  } finally {
    game.stop();
  }
});

Deno.test("menuDown walks Resume, Graphics, Language, Back to title and wraps", async () => {
  const { game, document } = await playing();
  try {
    tap(game, "pause");
    const seen = [focusedItem(document)];
    for (let i = 0; i < 4; i++) {
      tap(game, "menuDown");
      seen.push(focusedItem(document));
    }
    assertEquals(seen, ["Resume", "menu.quality", "menu.language", "Back to title", "Resume"]);
    tap(game, "menuRight");
    assertEquals(focusedItem(document), "Resume", "left/right on a button does nothing");
  } finally {
    game.stop();
  }
});

Deno.test("the Graphics stepper stores the Player's quality in Local Settings", async () => {
  const { game, document } = await playing();
  try {
    tap(game, "pause");
    const menu = screenRoot(document, PAUSE_MENU);
    assertEquals(stepperValue(menu, "menu.quality"), "Automatic", "no renderer, no choice: auto");
    tap(game, "menuDown");
    tap(game, "menuRight");
    assertEquals(game.settings.value.quality, "low");
    assertEquals(stepperValue(menu, "menu.quality"), "Low");
    tapTimes(game, "menuRight", 2);
    assertEquals(game.settings.value.quality, "high");
    tap(game, "menuLeft");
    assertEquals(stepperValue(menu, "menu.quality"), "Medium");
  } finally {
    game.stop();
  }
});

Deno.test("without a stored choice the Graphics stepper shows the quality the Game runs", async () => {
  const { game, document } = await playing({ currentQuality: () => "medium" });
  try {
    tap(game, "pause");
    assertEquals(stepperValue(screenRoot(document, PAUSE_MENU), "menu.quality"), "Medium");
    game.settings.update({ quality: "high" });
    game.step(1);
    assertEquals(stepperValue(screenRoot(document, PAUSE_MENU), "menu.quality"), "High");
  } finally {
    game.stop();
  }
});

Deno.test("the Language stepper switches the menu and the HUD to German and back to the system", async () => {
  const { game, document } = await playing();
  try {
    tap(game, "pause");
    const menu = screenRoot(document, PAUSE_MENU);
    assertEquals(stepperValue(menu, "menu.language"), "System language");
    tapTimes(game, "menuDown", 2);
    tapTimes(game, "menuRight", 2); // System language -> English -> Deutsch
    assertEquals(game.ui.localization.locale, "de");
    assertEquals(game.settings.value.locale, "de", "persisted");
    assertEquals(byId(document, "demo-resume").textContent, "Weiter");
    assertEquals(menu.querySelector("h1")?.textContent, "Pause");
    assertEquals(byId(document, "parts-counter").textContent, "0 Teile von 11");
    const value = menu.querySelectorAll(".toy-stepper__value")[1];
    assertEquals([value.textContent, value.getAttribute("lang")], ["Deutsch", "de"]);
    tap(game, "menuRight"); // wraps to System language: follow the browser again
    assertEquals(game.ui.localization.followsBrowser, true);
    assertEquals(game.settings.value.locale, undefined);
    assertEquals(byId(document, "demo-resume").textContent, "Resume");
  } finally {
    game.stop();
  }
});

Deno.test("the Controls list names each Action with its Glyph and holds no focusable item", async () => {
  const { game, document } = await playing();
  try {
    tap(game, "pause");
    const list = screenRoot(document, PAUSE_MENU).querySelector(".demo-controls")!;
    const rows = list.querySelectorAll(".demo-control");
    assertEquals(rows.map((row) => row.querySelector("toy-glyph")?.getAttribute("action")), [
      ...CONTROLS_LIST,
    ]);
    assertEquals(rows.map((row) => row.textContent.trim()), ["Move", "Jump", "Dash", "Wind up"]);
    for (const glyph of list.querySelectorAll("toy-glyph")) {
      assertEquals(glyph.getAttribute("label"), "control", "the visible name says the Action");
    }
    assertEquals(list.querySelectorAll("button, [data-toy-focusable]").length, 0);
  } finally {
    game.stop();
  }
});

Deno.test("Resume closes the menu and Ticks run again; menuBack closes it too", async () => {
  const { game } = await playing();
  try {
    tap(game, "pause");
    tap(game, "menuConfirm"); // Resume has focus
    assertEquals(game.ui.screens.names, []);
    assertEquals(game.time.holds, []);
    const tick = game.time.tick;
    game.advance(1 / 20); // three Ticks of real time
    assert(game.time.tick > tick, "Ticks run after Resume");
    tap(game, "pause");
    tap(game, "menuBack");
    assertEquals(game.ui.screens.names, []);
  } finally {
    game.stop();
  }
});

Deno.test("Back to title replaces the menu with the title Screen, which holds Ticks again", async () => {
  const { game, document } = await playing();
  try {
    tap(game, "pause");
    tap(game, "menuUp"); // wraps to Back to title
    assertEquals(focusedItem(document), "Back to title");
    tap(game, "menuConfirm");
    assertEquals(game.ui.screens.names, [TITLE_SCREEN]);
    assertEquals(game.time.holds, [`ui.screen:${TITLE_SCREEN}`]);
    assertEquals(game.input.contexts.stack, ["gameplay", "menu"]);
  } finally {
    game.stop();
  }
});
