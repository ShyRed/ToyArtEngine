/**
 * The controls hint and the felt Glyph Set (M05 contract §9.2, §16.7) headless on the fake document:
 * the hint waits for Play, shows the top-down Tabletop's dash (not jump) with decorative Glyphs,
 * and leaves after {@link PLAY_HINT_SECONDS} of play; the demo's Glyph Set is active over the engine
 * defaults.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { byId, startDemoUi, tap } from "../testing/demo_ui_test_kit.ts";
import { PLAY_HINT_ID, PLAY_HINT_LINE_CLASS, PLAY_HINT_SECONDS } from "./play_hint.ts";

Deno.test("the hint waits for Play, shows move and dash on the Tabletop, and leaves after 10 s", async () => {
  const { game, document } = await startDemoUi();
  try {
    const hint = byId(document, PLAY_HINT_ID);
    assert(hint.hasAttribute("hidden"), "hidden under the title Screen");
    tap(game, "menuConfirm"); // Play
    assertEquals(hint.hasAttribute("hidden"), false);
    // The dialogue box layout (M22 §17): a speaker plate over the line.
    assertEquals(hint.querySelector(".demo-dialog__plate")?.textContent, "Windup");
    const line = hint.querySelector(`.${PLAY_HINT_LINE_CLASS}`)!;
    const visible = line.children.filter((part) => !part.hasAttribute("hidden"));
    assertEquals(visible.map((part) => part.textContent.trim()), ["Move", "Dash"]);
    for (const glyph of hint.querySelectorAll("toy-glyph")) {
      assertEquals(glyph.getAttribute("label"), "control", "the words name the Actions");
    }
    game.step(Math.ceil(PLAY_HINT_SECONDS * 60));
    assert(hint.hasAttribute("hidden"), "gone after the first seconds of play");
  } finally {
    game.stop();
  }
});

Deno.test("the felt Glyph Set is active over the engine defaults", async () => {
  const { game } = await startDemoUi();
  try {
    const glyphs = game.ui.glyphs;
    assertEquals(glyphs.set, "data.glyphs-felt");
    assertEquals(glyphs.describe("Touch.ButtonA").kind, "shape");
    assertEquals(glyphs.describe("Gamepad.Start").kind, "shape");
    assertEquals(glyphs.describe("KeyE"), { kind: "key", label: "E" });
  } finally {
    game.stop();
  }
});
