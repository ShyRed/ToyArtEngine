/**
 * `hudTimer` (UI-05, M05 contract §12.3): m:ss and h:mm:ss formatting, a write only when the shown
 * text changes (whole seconds), `role="timer"` named by `labelKey`, and the `label`.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { FakeUiText } from "../../testing/fake_dom.ts";
import { uiRuntimeInternal } from "../../ui_runtime.ts";
import { createScreenTestUi } from "../../screens/screen_test_support.ts";
import { formatTimer, hudTimer } from "./hud_timer.ts";

Deno.test("formatTimer: m:ss below an hour, h:mm:ss from one hour, 0:00 for negatives", () => {
  assertEquals(formatTimer(0), "0:00");
  assertEquals(formatTimer(65.9), "1:05");
  assertEquals(formatTimer(3600), "1:00:00");
  assertEquals(formatTimer(3725), "1:02:05");
  assertEquals(formatTimer(-3), "0:00");
  assertEquals(formatTimer(Number.NaN), "0:00");
});

Deno.test("the timer writes only when the shown second changes", () => {
  const test = createScreenTestUi();
  try {
    const { game, ui } = test;
    let seconds = 59.1;
    const timer = hudTimer(ui, { seconds: () => seconds, labelKey: "hud.time", label: "clock" });
    game.step(1);
    assertEquals(timer.element.textContent, "0:59");
    assertEquals(timer.element.getAttribute("role"), "timer");
    assertEquals(timer.element.getAttribute("aria-label"), "Time");
    const value = timer.element.querySelector(".toy-timer__value")!;
    const text = value.childNodes[0] as FakeUiText;
    for (const value of [59.4, 59.9]) {
      seconds = value;
      game.step(1);
    }
    assertEquals(text.writes, 0, "the same second writes nothing");
    seconds = 60.2;
    game.step(1);
    assertEquals([timer.element.textContent, text.writes], ["1:00", 1]);
    assertEquals(uiRuntimeInternal(ui).boundWrites("clock"), 2);
  } finally {
    test.game.stop();
  }
});
