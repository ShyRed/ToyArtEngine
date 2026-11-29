/**
 * `hudObjective` and `hudMinimap` (UI-05, M05 contract §12.3): the objective message follows its
 * key and argument selectors (written only on change), hides while the key is null and follows the
 * locale; the minimap is an empty square themed container.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { FakeUiElement, FakeUiText } from "../../testing/fake_dom.ts";
import { createScreenTestUi } from "../../screens/screen_test_support.ts";
import { hudMinimap } from "./hud_minimap.ts";
import { hudObjective } from "./hud_objective.ts";

Deno.test("the objective follows its key and arguments, writes on change only, hides on null", () => {
  const test = createScreenTestUi();
  try {
    const { game, ui } = test;
    let key: string | null = "goal.find";
    let count = 3;
    const objective = hudObjective(ui, {
      key: () => key,
      args: { count: () => count },
      label: "goal",
    });
    ui.mount("top", objective.element);
    game.step(1);
    const element = objective.element as FakeUiElement;
    assert(element.classList.contains("toy-objective"));
    assertEquals(element.textContent, "Find 3 gears");
    assertEquals(element.hasAttribute("hidden"), false);
    const text = element.querySelector(".toy-text")!.childNodes[0] as FakeUiText;
    game.step(3);
    assertEquals(text.writes, 0, "unchanged: nothing written");
    count = 2;
    game.step(1);
    assertEquals(element.textContent, "Find 2 gears");
    key = "goal.exit";
    game.step(1);
    assertEquals(element.textContent, "Reach the exit");
    key = null;
    game.step(1);
    assertEquals(element.hasAttribute("hidden"), true);
    objective.dispose();
  } finally {
    test.game.stop();
  }
});

Deno.test("the minimap is an empty square panel of sizePx", () => {
  const test = createScreenTestUi();
  try {
    const minimap = hudMinimap(test.ui, { sizePx: 160 });
    const element = minimap.element as FakeUiElement;
    assert(element.classList.contains("toy-minimap") && element.classList.contains("toy-panel"));
    assertEquals(element.style.getPropertyValue("width"), "160px");
    assertEquals(element.style.getPropertyValue("height"), "160px");
    assertEquals(element.childNodes.length, 0);
    assertEquals(hudMinimap(test.ui).element.style.getPropertyValue("width"), "128px");
    minimap.dispose();
  } finally {
    test.game.stop();
  }
});
