/**
 * The menu list (UI-04, M16 contract §17.2): a `.toy-menu-list` of buttons with `data-toy-action`,
 * the first as the focus group's start, menuDown + menuConfirm pressing, a `disabled` selector that
 * removes the button from the group and blocks presses, and TAE9410 for an empty list.
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import { defineScreen } from "../screens/define_screen.ts";
import type { FocusGroup } from "../screens/focus_group.ts";
import { createScreenTestUi, pressFor } from "../screens/screen_test_support.ts";
import type { FakeUiElement } from "../testing/fake_dom.ts";
import { menuList } from "./menu_list.ts";

Deno.test("buttons per item; menuDown and menuConfirm press; disabled items are skipped", () => {
  const test = createScreenTestUi();
  try {
    const pressed: string[] = [];
    const state = { quitDisabled: true };
    const groups: FocusGroup[] = [];
    test.ui.screens.push(defineScreen({
      name: "menuScreen",
      doc: "A menu list.",
      mount(host) {
        const list = menuList(host.ui, {
          items: [
            { id: "resume", labelKey: "menu.resume" },
            { id: "quit", labelKey: "menu.quit", disabled: () => state.quitDisabled },
            { id: "language", labelKey: "menu.language" },
          ],
          onPress: (id) => pressed.push(id),
        });
        host.element.append(list.element);
        groups.push(host.focusGroup(list.element));
      },
    }));
    test.game.step(1);
    const list = (test.ui.slot("modal") as FakeUiElement).querySelector(".toy-menu-list")!;
    assertEquals(list.getAttribute("role"), "list");
    const buttons = list.querySelectorAll("button");
    assertEquals(buttons.map((button) => button.getAttribute("data-toy-action")), [
      "resume",
      "quit",
      "language",
    ]);
    assertEquals(buttons.map((button) => button.textContent), ["Resume", "Quit?", "Language"]);
    assertEquals(test.document.activeElement, buttons[0]);
    assertEquals(groups[0].items.length, 2, "the disabled button is no item");
    pressFor(test, "menuDown");
    pressFor(test, "menuConfirm");
    assertEquals(pressed, ["language"]);
    buttons[1].click();
    assertEquals(pressed, ["language"], "a disabled item cannot be pressed");
    state.quitDisabled = false;
    test.game.step(1);
    buttons[1].click();
    assertEquals(pressed, ["language", "quit"]);
  } finally {
    test.game.stop();
  }
});

Deno.test("TAE9410 for an empty list", () => {
  const test = createScreenTestUi();
  try {
    assertThrows(() => menuList(test.ui, { items: [], onPress() {} }), Error, "TAE9410");
  } finally {
    test.game.stop();
  }
});
