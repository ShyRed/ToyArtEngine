/**
 * The tab strip (UI-15, M16 contract §17.2): a `role="tablist"` of `role="tab"` buttons with
 * `aria-selected` and the roving start on the selected tab, menuLeft/menuRight selecting through
 * focus (automatic activation), clicks selecting, no change for the shown tab, and TAE9410.
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import { defineScreen } from "../screens/define_screen.ts";
import { createScreenTestUi, pressFor } from "../screens/screen_test_support.ts";
import type { FakeUiElement } from "../testing/fake_dom.ts";
import { tabStrip } from "./tab_strip.ts";

type Tab = "one" | "two" | "three";

function tabsScreen(state: { tab: Tab; changes: Tab[] }) {
  return defineScreen({
    name: "tabsScreen",
    doc: "A tab strip as a horizontal group.",
    mount(host) {
      const strip = tabStrip<Tab>(host.ui, {
        tabs: [
          { id: "one", labelKey: "menu.resume" },
          { id: "two", labelKey: "menu.language" },
          { id: "three", labelKey: "menu.paused" },
        ],
        value: () => state.tab,
        onChange(id) {
          state.tab = id;
          state.changes.push(id);
        },
      });
      host.element.append(strip.element);
      host.focusGroup(strip.element, { orientation: "horizontal" });
    },
  });
}

Deno.test("tablist structure; the selected tab starts focused and carries aria-selected", () => {
  const test = createScreenTestUi();
  try {
    const state = { tab: "two" as Tab, changes: [] as Tab[] };
    test.ui.screens.push(tabsScreen(state));
    test.game.step(1);
    const list = (test.ui.slot("modal") as FakeUiElement).querySelector('[role="tablist"]')!;
    assertEquals(list.getAttribute("class"), "toy-tabs");
    const tabs = list.querySelectorAll('[role="tab"]');
    assertEquals(tabs.map((tab) => tab.textContent), ["Resume", "Language", "Paused"]);
    assertEquals(tabs.map((tab) => tab.getAttribute("aria-selected")), ["false", "true", "false"]);
    assertEquals(tabs[1].getAttribute("data-toy-tab"), "two");
    assertEquals(tabs[1].id.endsWith("-two"), true);
    assertEquals(test.document.activeElement, tabs[1]);
    assertEquals(state.changes, [], "focusing the selected tab changes nothing");
  } finally {
    test.game.stop();
  }
});

Deno.test("menuRight/menuLeft select the neighbouring tab; a click selects", () => {
  const test = createScreenTestUi();
  try {
    const state = { tab: "one" as Tab, changes: [] as Tab[] };
    test.ui.screens.push(tabsScreen(state));
    test.game.step(1);
    pressFor(test, "menuRight");
    assertEquals(state.tab, "two");
    pressFor(test, "menuRight");
    assertEquals(state.tab, "three");
    pressFor(test, "menuLeft");
    assertEquals(state.tab, "two");
    const tabs = (test.ui.slot("modal") as FakeUiElement).querySelectorAll('[role="tab"]');
    tabs[0].click();
    test.game.step(1);
    assertEquals(state.tab, "one");
    assertEquals(tabs.map((tab) => tab.getAttribute("aria-selected")), ["true", "false", "false"]);
    assertEquals(state.changes, ["two", "three", "two", "one"]);
  } finally {
    test.game.stop();
  }
});

Deno.test("TAE9410 with fewer than 2 tabs", () => {
  const test = createScreenTestUi();
  try {
    assertThrows(
      () =>
        tabStrip(test.ui, {
          tabs: [{ id: "only", labelKey: "menu.resume" }],
          value: () => "only",
          onChange() {},
        }),
      Error,
      "TAE9410",
    );
  } finally {
    test.game.stop();
  }
});
