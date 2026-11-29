/**
 * `hudBar` (UI-05, M05 contract §12.3): `role="meter"` with `aria-valuenow` 0–100 written on
 * change only, its name from `labelKey`, the kind class, the outlined fill length, clamping and the
 * `label` on the main Bound.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { FakeUiElement } from "../../testing/fake_dom.ts";
import { uiRuntimeInternal } from "../../ui_runtime.ts";
import { createScreenTestUi } from "../../screens/screen_test_support.ts";
import { hudBar } from "./hud_bar.ts";

Deno.test("a meter with aria-valuenow written on change, a named, kind-classed, clamped bar", () => {
  const test = createScreenTestUi();
  try {
    const { game, ui } = test;
    let value = 0.5;
    const bar = hudBar(ui, {
      value: () => value,
      labelKey: "hud.health",
      kind: "danger",
      label: "hp",
    });
    ui.mount("top-left", bar.element);
    game.step(1);
    const element = bar.element as FakeUiElement;
    assertEquals(element.getAttribute("role"), "meter");
    assertEquals([element.getAttribute("aria-valuemin"), element.getAttribute("aria-valuemax")], [
      "0",
      "100",
    ]);
    assertEquals(element.getAttribute("aria-valuenow"), "50");
    assertEquals(element.getAttribute("aria-label"), "Health");
    assert(element.classList.contains("toy-bar") && element.classList.contains("toy-bar--danger"));
    assert(element.querySelector(".toy-bar__fill") !== null);
    assertEquals(element.style.getPropertyValue("--toy-bar-value"), "0.5");
    const writes = element.writes.attributes;
    value = 0.501; // same rounded percentage
    game.step(2);
    assertEquals(element.writes.attributes, writes);
    value = 7;
    game.step(1);
    assertEquals(element.getAttribute("aria-valuenow"), "100", "clamped to 1");
    value = -1;
    game.step(1);
    assertEquals(element.getAttribute("aria-valuenow"), "0");
    assertEquals(uiRuntimeInternal(ui).boundWrites("hp"), 3);
  } finally {
    test.game.stop();
  }
});
