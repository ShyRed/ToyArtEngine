/**
 * The focus ring (A11Y-06, M05 contract §4.3, §11.5): every keyboard or gamepad focus move made by
 * navigation calls `focus({ focusVisible: true })` and moves `.toy-focus-ring` to the new item;
 * pointer-initiated focus never gets the class, and blur removes it.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { FakeUiElement } from "../testing/fake_dom.ts";
import { defineScreen } from "./define_screen.ts";
import { FOCUS_RING_CLASS } from "./screen_focus.ts";
import { buttonList, createScreenTestUi, pressFor } from "./screen_test_support.ts";

const menu = defineScreen({
  name: "ringMenu",
  doc: "Three buttons.",
  mount: (host) => void host.focusGroup(buttonList(host, ["a", "b", "c"])),
});

const ringed = (elements: FakeUiElement[]) =>
  elements.filter((element) => element.classList.contains(FOCUS_RING_CLASS)).map((e) => e.id);

Deno.test("navigation moves the ring with focus; only one item carries it", () => {
  const test = createScreenTestUi();
  try {
    test.ui.screens.push(menu);
    const buttons = test.document.querySelectorAll("button");
    assertEquals(ringed(buttons), ["a"]);
    pressFor(test, "menuDown");
    assertEquals(ringed(buttons), ["b"]);
    assertEquals((test.document.activeElement as FakeUiElement).lastFocusOptions, {
      focusVisible: true,
    });
  } finally {
    test.game.stop();
  }
});

Deno.test("pointer input removes the ring and pointer-initiated focus never gets it", () => {
  const test = createScreenTestUi();
  try {
    test.ui.screens.push(menu);
    const buttons = test.document.querySelectorAll("button");
    const c = buttons[2];
    c.dispatch("pointerdown");
    c.focus(); // the click focuses the button natively
    assertEquals(ringed(buttons), []);
    assertEquals(test.ui.lastActivation, "pointer");
    pressFor(test, "menuUp");
    assertEquals(ringed(buttons), ["b"], "the next keyboard move shows it again");
  } finally {
    test.game.stop();
  }
});

Deno.test("blur removes the ring", () => {
  const test = createScreenTestUi();
  try {
    test.ui.screens.push(menu);
    const a = test.document.querySelectorAll("#a")[0];
    assert(a.classList.contains(FOCUS_RING_CLASS));
    a.blur();
    assert(!a.classList.contains(FOCUS_RING_CLASS));
  } finally {
    test.game.stop();
  }
});
