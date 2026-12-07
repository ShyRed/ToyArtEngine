/**
 * The toggle control (UI-15, M16 contract §17.2): a `role="switch"` button named by its label,
 * `aria-checked` from the value, menuConfirm and clicks flipping it, a focus group item, the
 * `.toy-toggle` class, and TAE9403 without a document.
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import { defineScreen } from "../screens/define_screen.ts";
import type { FocusGroup } from "../screens/focus_group.ts";
import { createScreenTestUi, pressFor } from "../screens/screen_test_support.ts";
import { createTestUi } from "../testing/ui_test_kit.ts";
import type { FakeUiElement } from "../testing/fake_dom.ts";
import { toggleControl } from "./toggle_control.ts";

Deno.test("a switch named by its label: menuConfirm and clicks flip it, aria-checked follows", () => {
  const test = createScreenTestUi();
  try {
    const state = { on: false };
    const groups: FocusGroup[] = [];
    test.ui.screens.push(defineScreen({
      name: "toggleScreen",
      doc: "A toggle in a group.",
      mount(host) {
        const toggle = toggleControl(host.ui, {
          labelKey: "menu.language",
          value: () => state.on,
          onChange: (on) => (state.on = on),
        });
        host.element.append(toggle.element);
        groups.push(host.focusGroup(host.element));
      },
    }));
    test.game.step(1);
    const toggle = (test.ui.slot("modal") as FakeUiElement).querySelector('[role="switch"]')!;
    assertEquals(toggle.tagName, "BUTTON");
    assertEquals(toggle.getAttribute("type"), "button");
    assertEquals(toggle.classList.contains("toy-toggle"), true);
    assertEquals(toggle.textContent, "Language");
    assertEquals(toggle.querySelector(".toy-toggle__track")!.getAttribute("aria-hidden"), "true");
    assertEquals(toggle.getAttribute("aria-checked"), "false");
    assertEquals(groups[0].items, [toggle]);
    pressFor(test, "menuConfirm");
    assertEquals(state.on, true);
    assertEquals(toggle.getAttribute("aria-checked"), "true");
    toggle.click();
    toggle.click(); // two clicks within one Frame flip twice
    assertEquals(state.on, true);
    toggle.click();
    test.game.step(1);
    assertEquals([state.on, toggle.getAttribute("aria-checked")], [false, "false"]);
    state.on = true; // a change from elsewhere shows on the next flush
    test.game.step(1);
    assertEquals(toggle.getAttribute("aria-checked"), "true");
  } finally {
    test.game.stop();
  }
});

Deno.test("TAE9403 without a document", () => {
  const headless = createTestUi({ document: null });
  try {
    assertThrows(
      () => toggleControl(headless.ui, { labelKey: "x", value: () => false, onChange() {} }),
      Error,
      "TAE9403",
    );
  } finally {
    headless.game.stop();
  }
});
