/**
 * The title Screen (M05 contract §16.7) headless on the fake document: what it shows, Play focused
 * and closing it, the device hints, and that Escape / Start do nothing on it. M22 §13.2: the
 * Screens v2 title classes (the backdrop itself is tested in `title_backdrop_test.ts`).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { byId, focusedItem, screenRoot, startDemoUi, tap } from "../testing/demo_ui_test_kit.ts";
import { TITLE_SCREEN } from "./title_screen.ts";

Deno.test("the title Screen shows the name, focuses Play and offers the language", async () => {
  const { game, document } = await startDemoUi();
  try {
    const root = screenRoot(document, TITLE_SCREEN);
    assertEquals(root.getAttribute("role"), "dialog");
    const title = root.querySelector("h1")!;
    assertEquals(title.textContent, "Windup Playroom");
    assertEquals(root.getAttribute("aria-labelledby"), title.id, "the heading names the Screen");
    assertEquals(document.activeElement, byId(document, "demo-play"));
    assertEquals(focusedItem(document), "Play");
    assert(byId(document, "demo-play").hasAttribute("data-toy-default-focus"));
    assert(root.querySelector('[data-toy-text="menu.language"]') !== null);
    // Screens v2 title layout; headless there is no renderer, so the backdrop is a plain panel.
    assert(root.classList.contains("toy-title"));
    assert(root.classList.contains("toy-title--none"));
  } finally {
    game.stop();
  }
});

Deno.test("the start hint names menuConfirm per device kind; touch Players read a tap hint", async () => {
  const { game, document } = await startDemoUi();
  try {
    const root = screenRoot(document, TITLE_SCREEN);
    for (const deviceClass of ["toy-hint--keyboard", "toy-hint--gamepad"]) {
      const hint = root.querySelector(`.${deviceClass}`)!;
      assertEquals(hint.getAttribute("data-toy-text"), "title.pressToStart");
      // The engine replaced {glyph} with a <toy-glyph> for the confirm Action.
      const glyph = hint.querySelector("toy-glyph")!;
      assertEquals(glyph.getAttribute("action"), "menuConfirm");
      assert(hint.textContent.startsWith("Press "), hint.textContent);
    }
    assertEquals(root.querySelector(".toy-hint--touch")?.textContent, "Tap Play to start");
  } finally {
    game.stop();
  }
});

Deno.test("the title holds Ticks, ignores pause and closes with Play", async () => {
  const { game } = await startDemoUi();
  try {
    assert(game.time.holds.includes(`ui.screen:${TITLE_SCREEN}`));
    assertEquals(game.input.contexts.stack, ["gameplay", "menu"]);
    tap(game, "pause");
    tap(game, "menuBack");
    assertEquals(game.ui.screens.names, [TITLE_SCREEN], "not dismissible");
    tap(game, "menuConfirm"); // Play has focus
    assertEquals(game.ui.screens.names, []);
    assertEquals(game.time.holds, []);
    assertEquals(game.input.contexts.stack, ["gameplay"]);
  } finally {
    game.stop();
  }
});
