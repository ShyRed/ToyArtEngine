/**
 * Default focus of Screens (UI-22, M22 contract §13.4, invariant 6): `defaultFocus` and
 * `[data-toy-default-focus]` on push, the last focused control or the default on pop, the root of
 * a Screen without a focusable control, and focus never outside the top Screen.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { FakeUiElement } from "../testing/fake_dom.ts";
import { defineScreen } from "./define_screen.ts";
import { DEFAULT_FOCUS_ATTRIBUTE } from "./default_focus.ts";
import {
  buttonList,
  createScreenTestUi,
  focusedId,
  pressFor,
  screenRoot,
} from "./screen_test_support.ts";

const withSelector = defineScreen({
  name: "withSelector",
  doc: "Three buttons; the default is #c.",
  defaultFocus: "#c",
  mount: (host) => void host.focusGroup(buttonList(host, ["a", "b", "c"])),
});

const withAttribute = defineScreen({
  name: "withAttribute",
  doc: "Three buttons; #b carries the default focus attribute.",
  mount(host) {
    const list = buttonList(host, ["a", "b", "c"]);
    list.querySelectorAll("#b")[0].setAttribute(DEFAULT_FOCUS_ATTRIBUTE, "");
    host.focusGroup(list);
  },
});

const plain = defineScreen({
  name: "plain",
  doc: "Two buttons, no default.",
  mount: (host) => void host.focusGroup(buttonList(host, ["x", "y"])),
});

const textOnly = defineScreen({
  name: "textOnly",
  doc: "A paragraph and no control.",
  mount(host) {
    const text = host.ui.document!.createElement("p");
    text.append("Nothing to press");
    host.element.append(text);
  },
});

Deno.test("push focuses defaultFocus, else the marked control, else the first item", () => {
  const test = createScreenTestUi();
  try {
    const { ui, document } = test;
    ui.screens.push(withSelector);
    assertEquals(focusedId(document), "c");
    ui.screens.pop();
    ui.screens.push(withAttribute);
    assertEquals(focusedId(document), "b");
    ui.screens.pop();
    ui.screens.push(plain);
    assertEquals(focusedId(document), "x");
  } finally {
    test.game.stop();
  }
});

Deno.test("the default control is the roving item, so navigation continues from it", () => {
  const test = createScreenTestUi();
  try {
    const { ui, document } = test;
    ui.screens.push(withSelector);
    pressFor(test, "menuUp");
    assertEquals(focusedId(document), "b");
  } finally {
    test.game.stop();
  }
});

Deno.test("a disabled or unknown defaultFocus falls back to the first item", () => {
  const test = createScreenTestUi();
  try {
    const { ui, document } = test;
    const disabled = defineScreen({
      name: "disabledDefault",
      doc: "The default control is disabled.",
      defaultFocus: "#b",
      mount(host) {
        const list = buttonList(host, ["a", "b"]);
        list.querySelectorAll("#b")[0].setAttribute("disabled", "");
        host.focusGroup(list);
      },
    });
    ui.screens.push(disabled);
    assertEquals(focusedId(document), "a");
    ui.screens.pop();
    ui.screens.push(defineScreen({ ...plain, name: "unknownDefault", defaultFocus: "#nope" }));
    assertEquals(focusedId(document), "x");
  } finally {
    test.game.stop();
  }
});

Deno.test("pop restores the last focused control of the Screen below", () => {
  const test = createScreenTestUi();
  try {
    const { ui, document } = test;
    ui.screens.push(withSelector);
    pressFor(test, "menuUp");
    assertEquals(focusedId(document), "b");
    ui.screens.push(plain);
    assertEquals(focusedId(document), "x");
    ui.screens.pop();
    assertEquals(focusedId(document), "b", "its last focused control");
  } finally {
    test.game.stop();
  }
});

Deno.test("pop focuses the default when the last focused control is gone", () => {
  const test = createScreenTestUi();
  try {
    const { ui, document } = test;
    ui.screens.push(withSelector);
    pressFor(test, "menuUp");
    const b = document.querySelectorAll("#b")[0];
    ui.screens.push(plain);
    b.parentElement!.remove(); // the remembered control leaves the DOM
    ui.screens.pop();
    assertEquals(focusedId(document), "c", "the Screen's default control");
  } finally {
    test.game.stop();
  }
});

Deno.test("a Screen without a focusable control focuses its root", () => {
  const test = createScreenTestUi();
  try {
    const { ui, document } = test;
    ui.screens.push(textOnly);
    const root = screenRoot(document, "textOnly") as FakeUiElement;
    assertEquals(document.activeElement, root);
    assertEquals(root.getAttribute("tabindex"), "-1");
  } finally {
    test.game.stop();
  }
});

Deno.test("focus never stays outside the top Screen while it is open", () => {
  const test = createScreenTestUi();
  try {
    const { ui, document } = test;
    ui.screens.push(plain);
    ui.screens.push(withSelector);
    const lower = document.querySelectorAll("#y")[0];
    lower.focus(); // inert in a browser; the flush's recovery takes it back
    test.game.step(1);
    const active = document.activeElement as FakeUiElement;
    assert(screenRoot(document, "withSelector")!.contains(active), `focus on ${active.id}`);
  } finally {
    test.game.stop();
  }
});
