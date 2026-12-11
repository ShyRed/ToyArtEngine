/**
 * Settings v5 reach the ui navigation (M22 contract §13.5): `accessibility.menuRepeatDelayS` and
 * `menuRepeatIntervalS` set the hold-to-repeat timing through the ui runtime's seam at once, and
 * every later change applies both values.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { setLogLevel } from "@toyart/core";
import { FakeUiDocument } from "../../../ui/src/testing/fake_dom.ts";
import { createGame } from "../create_game.ts";

setLogLevel("physics", "error");

Deno.test("the menu repeat settings drive the ui navigation's repeat timing", () => {
  const game = createGame({ headless: true, ui: { document: new FakeUiDocument() } });
  try {
    const calls: [number, number][] = [];
    const ui = game.ui as unknown as { setMenuRepeat(delayS: number, intervalS: number): void };
    const original = ui.setMenuRepeat.bind(ui);
    ui.setMenuRepeat = (delayS, intervalS) => {
      calls.push([delayS, intervalS]);
      original(delayS, intervalS);
    };
    game.settings.update({ accessibility: { menuRepeatDelayS: 0.6 } });
    game.step(1);
    assertEquals(calls.at(-1), [0.6, 0.12]);
    game.settings.update({ accessibility: { menuRepeatIntervalS: 0.2 } });
    game.step(1);
    assertEquals(calls.at(-1), [0.6, 0.2]);
  } finally {
    game.stop();
  }
});
