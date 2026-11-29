/**
 * `hudHearts` (UI-05, M05 contract §12.3): `role="img"` with a localized `aria-label`, one
 * `.toy-heart[data-fill]` per heart, half hearts (2.5 → two full, one half), fills written only
 * when they change, hearts rebuilt when the maximum changes, and the `label` on the main Bound.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { FakeUiElement } from "../../testing/fake_dom.ts";
import { uiRuntimeInternal } from "../../ui_runtime.ts";
import { createScreenTestUi } from "../../screens/screen_test_support.ts";
import { heartFill, hudHearts } from "./hud_hearts.ts";

const fills = (element: FakeUiElement) =>
  element.querySelectorAll(".toy-heart").map((heart) => heart.getAttribute("data-fill"));

Deno.test("heartFill: full, half and empty per heart", () => {
  assertEquals([0, 1, 2].map((i) => heartFill(5, i)), ["full", "full", "half"]);
  assertEquals([0, 1, 2].map((i) => heartFill(0, i)), ["empty", "empty", "empty"]);
});

Deno.test("hearts show halves, are named, and write only fills that change", () => {
  const test = createScreenTestUi();
  try {
    const { game, ui } = test;
    let value = 2.5;
    let max = 3;
    const hearts = hudHearts(ui, { value: () => value, max: () => max, label: "test.hearts" });
    ui.mount("top-right", hearts.element);
    game.step(1);
    const element = hearts.element as FakeUiElement;
    assertEquals(element.getAttribute("role"), "img");
    assertEquals(element.getAttribute("aria-label"), "2.5 of 3 hearts");
    assertEquals(fills(element), ["full", "full", "half"]);
    const third = element.querySelectorAll(".toy-heart")[2];
    const first = element.querySelectorAll(".toy-heart")[0];
    const firstWrites = first.writes.attributes;
    value = 2.75; // still shown as 2.5
    game.step(1);
    assertEquals(fills(element), ["full", "full", "half"]);
    value = 2;
    game.step(1);
    assertEquals(fills(element), ["full", "full", "empty"]);
    assertEquals(first.writes.attributes, firstWrites, "unchanged hearts are not written");
    assertEquals(third.getAttribute("data-fill"), "empty");
    max = 5;
    game.step(1);
    assertEquals(fills(element), ["full", "full", "empty", "empty", "empty"]);
    assertEquals(element.getAttribute("aria-label"), "2 of 5 hearts");
    max = 1;
    game.step(1);
    assertEquals(fills(element), ["full"], "value clamped to the maximum");
    assertEquals(uiRuntimeInternal(ui).boundWrites("test.hearts") > 0, true);
    hearts.dispose();
  } finally {
    test.game.stop();
  }
});

Deno.test("a custom labelKey names the hearts", () => {
  const test = createScreenTestUi();
  try {
    const hearts = hudHearts(test.ui, { value: () => 1, max: () => 2, labelKey: "hud.health" });
    test.game.step(1);
    assertEquals(hearts.element.getAttribute("aria-label"), "Health");
  } finally {
    test.game.stop();
  }
});
