/**
 * Focus rules of the Screen Stack (UI-11, A11Y-06, M05 contract §11.2 step 5, §11.5): focus on
 * push (focusVisible and the ring, or none after a pointer push), focus restore on pop, focus kept
 * outside this Game's container, Tab containment both ways, recovery after the focused node is
 * removed, and the dev console's focus over an open Screen.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { FakeUiElement } from "../testing/fake_dom.ts";
import { defineScreen } from "./define_screen.ts";
import { FOCUS_RING_CLASS } from "./screen_focus.ts";
import {
  buttonList,
  createScreenTestUi,
  focusedId,
  screenRoot,
  testButton,
} from "./screen_test_support.ts";

const menu = defineScreen({
  name: "menu",
  doc: "Three buttons in one group.",
  mount(host) {
    host.focusGroup(buttonList(host, ["a", "b", "c"]));
  },
});

/** A Screen with a group of two buttons and one button outside every group. */
const withClose = defineScreen({
  name: "withClose",
  doc: "A group plus a free button.",
  mount(host) {
    host.focusGroup(buttonList(host, ["first", "second"]));
    host.element.append(testButton(host.ui.document as never, "close"));
  },
});

Deno.test("push focuses the first item with focusVisible and the ring; pop restores the old focus", () => {
  const test = createScreenTestUi();
  try {
    const { ui, document } = test;
    const hudButton = testButton(document, "hudButton");
    ui.mount("top-left", hudButton);
    hudButton.focus();
    ui.screens.push(menu);
    const a = document.activeElement as FakeUiElement;
    assertEquals(a.id, "a");
    assertEquals(a.lastFocusOptions, { focusVisible: true });
    assert(a.classList.contains(FOCUS_RING_CLASS));
    assertEquals(a.getAttribute("tabindex"), "0", "roving tabindex");
    assertEquals(
      screenRoot(document, "menu")!.querySelectorAll("button").map((b) =>
        b.getAttribute("tabindex")
      ),
      ["0", "-1", "-1"],
    );
    ui.screens.pop();
    assertEquals(focusedId(document), "hudButton", "the remembered element gets focus back");
    assert(!a.classList.contains(FOCUS_RING_CLASS), "the ring left with the focus");
  } finally {
    test.game.stop();
  }
});

Deno.test("a push after pointer input focuses without the ring", () => {
  const test = createScreenTestUi();
  try {
    const { ui, document } = test;
    (ui.layer("world") as FakeUiElement).dispatch("pointerdown");
    assertEquals(ui.lastActivation, "pointer");
    ui.screens.push(menu);
    const a = document.activeElement as FakeUiElement;
    assertEquals(a.lastFocusOptions, { focusVisible: false });
    assert(!a.classList.contains(FOCUS_RING_CLASS));
  } finally {
    test.game.stop();
  }
});

Deno.test("focus outside this Game's container stays where it is; the item still gets tabindex 0", () => {
  const test = createScreenTestUi();
  try {
    const { ui, document, game } = test;
    const field = document.createElement("input");
    field.id = "inspectorField";
    document.body.append(field);
    field.focus();
    ui.screens.push(menu);
    assertEquals(focusedId(document), "inspectorField");
    assertEquals(document.querySelectorAll("#a")[0].getAttribute("tabindex"), "0");
    game.step(2);
    assertEquals(focusedId(document), "inspectorField", "recovery does not steal it either");
  } finally {
    test.game.stop();
  }
});

Deno.test("Tab wraps from the last tabbable to the first and Shift+Tab back; the middle is native", () => {
  const test = createScreenTestUi();
  try {
    const { ui, document } = test;
    ui.screens.push(withClose);
    const first = document.querySelectorAll("#first")[0];
    const close = document.querySelectorAll("#close")[0];
    assertEquals(focusedId(document), "first");
    const shiftTab = first.dispatch("keydown", { key: "Tab", shiftKey: true });
    assert(shiftTab.defaultPrevented);
    assertEquals(focusedId(document), "close", "Shift+Tab from the first wraps to the last");
    const tab = close.dispatch("keydown", { key: "Tab", shiftKey: false });
    assert(tab.defaultPrevented);
    assertEquals(focusedId(document), "first", "Tab from the last wraps to the first");
    const second = document.querySelectorAll("#second")[0];
    second.setAttribute("tabindex", "0");
    first.setAttribute("tabindex", "0");
    const middle = first.dispatch("keydown", { key: "Tab", shiftKey: false });
    assert(!middle.defaultPrevented, "inside the Screen the browser moves focus");
  } finally {
    test.game.stop();
  }
});

Deno.test("recovery: removing the focused button re-focuses the group's clamped last index", () => {
  const test = createScreenTestUi();
  try {
    const { ui, document, game } = test;
    ui.screens.push(menu);
    document.querySelectorAll("#c")[0].focus();
    game.step(1);
    document.querySelectorAll("#c")[0].parentElement!.remove();
    assertEquals(document.activeElement, document.body);
    game.step(1);
    assertEquals(focusedId(document), "b", "index 2 clamped to the last item");
  } finally {
    test.game.stop();
  }
});

Deno.test("focus in the dev layer is left alone; when the console closes the Screen gets it back", () => {
  const test = createScreenTestUi();
  try {
    const { ui, document, game } = test;
    ui.screens.push(menu);
    const consoleInput = document.createElement("input");
    consoleInput.id = "console";
    (ui.layer("dev") as FakeUiElement).append(consoleInput);
    consoleInput.focus();
    game.step(2);
    assertEquals(focusedId(document), "console");
    consoleInput.remove();
    game.step(1);
    assertEquals(focusedId(document), "a");
  } finally {
    test.game.stop();
  }
});

Deno.test("focus in the editor layer is left alone while a modal Screen is open (M08 §19)", () => {
  const test = createScreenTestUi();
  try {
    const { ui, document, game } = test;
    ui.screens.push(menu);
    const field = document.createElement("input");
    field.id = "inspector-field";
    (ui.layer("editor") as FakeUiElement).append(field);
    field.focus();
    game.step(2);
    assertEquals(focusedId(document), "inspector-field");
  } finally {
    test.game.stop();
  }
});

Deno.test("pop of the last Screen with nothing to restore blurs the leaving item", () => {
  const test = createScreenTestUi();
  try {
    const { ui, document } = test;
    ui.screens.push(menu);
    ui.screens.pop();
    assertEquals(document.activeElement, document.body);
  } finally {
    test.game.stop();
  }
});
