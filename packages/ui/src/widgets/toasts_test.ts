/**
 * Toasts (UI-12, M05 contract §12.2, §18.8): at most three visible with a FIFO queue, the
 * length-scaled duration, timers on real time (`game.advance`) that also run during Tick Holds,
 * hover and focus pause, one announcement each (danger assertive), the DOM classes, dismiss,
 * clear, and TAE9405; since M22 (§15.3) the sprite icon per kind, the "+n" chip and the progress
 * line paused with the timer.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import type { FakeUiElement } from "../testing/fake_dom.ts";
import { advanceFrames, uiModulesLoaded } from "../testing/ui_test_kit.ts";
import { createScreenTestUi } from "../screens/screen_test_support.ts";
import { MAX_VISIBLE_TOASTS, TOAST_ICONS, toastDuration } from "./toasts.ts";

/** Texts of the visible toasts (the "+n" chip excluded). */
const visibleTexts = (slot: FakeUiElement) =>
  slot.children.filter((child) => child.classList.contains("toy-toast")).map((child) =>
    child.textContent
  );

Deno.test("a toast shows in the next flush and expires after its time of real Frames", async () => {
  const test = createScreenTestUi();
  try {
    const { game, ui } = test;
    ui.toasts.show({ text: "Saved" });
    await uiModulesLoaded(test.ui); // the toast code loads on demand (M22 §2.3)
    game.advance(0.5);
    assertEquals(ui.toasts.count, 1);
    assertEquals(visibleTexts(ui.slot("toast") as FakeUiElement), ["Saved"]);
    advanceFrames(game, 30, 0.1); // past max(3 s, 1 s + 0.06 s × 5 characters)
    assertEquals(ui.toasts.count, 0);
    assertEquals(visibleTexts(ui.slot("toast") as FakeUiElement), []);
  } finally {
    test.game.stop();
  }
});

Deno.test("step() Frames have no real time: toasts never expire under step", async () => {
  const test = createScreenTestUi();
  try {
    test.ui.toasts.show({ text: "Saved" });
    await uiModulesLoaded(test.ui); // the toast code loads on demand (M22 §2.3)
    test.game.step(600);
    assertEquals(test.ui.toasts.count, 1);
  } finally {
    test.game.stop();
  }
});

Deno.test("at most three are visible; the rest wait in order and move up as toasts expire", async () => {
  const test = createScreenTestUi();
  try {
    const { game, ui } = test;
    for (const text of ["one", "two", "three", "four", "five"]) ui.toasts.show({ text });
    await uiModulesLoaded(test.ui); // the toast code loads on demand (M22 §2.3)
    game.advance(0.01);
    const slot = ui.slot("toast") as FakeUiElement;
    assertEquals(MAX_VISIBLE_TOASTS, 3);
    assertEquals(visibleTexts(slot), ["one", "two", "three"]);
    assertEquals(ui.toasts.count, 5);
    advanceFrames(game, 31, 0.1);
    assertEquals(visibleTexts(slot), ["four", "five"]);
    assertEquals(ui.toasts.count, 2);
  } finally {
    test.game.stop();
  }
});

Deno.test("the duration grows with the text: max(durationS, 1 s + 0.06 s per character)", async () => {
  assertEquals(toastDuration("Saved"), 3);
  assertEquals(toastDuration("x".repeat(50)), 4);
  assertEquals(toastDuration("x".repeat(50), 6), 6);
  const test = createScreenTestUi();
  try {
    const { game, ui } = test;
    ui.toasts.show({ text: "x".repeat(50) });
    await uiModulesLoaded(test.ui); // the toast code loads on demand (M22 §2.3)
    game.advance(0.01);
    advanceFrames(game, 35, 0.1);
    assertEquals(ui.toasts.count, 1, "still readable after 3.5 s");
    advanceFrames(game, 6, 0.1);
    assertEquals(ui.toasts.count, 0);
  } finally {
    test.game.stop();
  }
});

Deno.test("hovering a toast or focus inside the toast layer pauses its timer", async () => {
  const test = createScreenTestUi();
  try {
    const { game, ui, document } = test;
    ui.toasts.show({ text: "Hover me" });
    await uiModulesLoaded(test.ui); // the toast code loads on demand (M22 §2.3)
    game.advance(0.01);
    const toast = (ui.slot("toast") as FakeUiElement).children[0];
    toast.dispatch("pointerenter");
    advanceFrames(game, 50, 0.1);
    assertEquals(ui.toasts.count, 1, "paused while hovered");
    toast.dispatch("pointerleave");
    const link = document.createElement("button");
    toast.append(link);
    link.focus();
    advanceFrames(game, 50, 0.1);
    assertEquals(ui.toasts.count, 1, "paused while focus is inside the toast layer");
    link.blur();
    advanceFrames(game, 35, 0.1);
    assertEquals(ui.toasts.count, 0);
  } finally {
    test.game.stop();
  }
});

Deno.test("toasts expire during Tick Holds (real time keeps going)", async () => {
  const test = createScreenTestUi();
  try {
    const release = test.game.world.resource("time").hold("test");
    test.ui.toasts.show({ text: "Held" });
    await uiModulesLoaded(test.ui); // the toast code loads on demand (M22 §2.3)
    advanceFrames(test.game, 35, 0.1);
    assertEquals(test.ui.toasts.count, 0);
    release();
  } finally {
    test.game.stop();
  }
});

Deno.test("each toast is announced once when it becomes visible; danger is assertive", async () => {
  const test = createScreenTestUi();
  try {
    const { game, ui, document } = test;
    const polite = document.querySelectorAll('[data-toy-announce="polite"]')[0];
    const assertive = document.querySelectorAll('[data-toy-announce="assertive"]')[0];
    ui.toasts.show({ key: "toast.saved", kind: "success" });
    await uiModulesLoaded(test.ui); // the toast code loads on demand (M22 §2.3)
    game.advance(0.01);
    assertEquals(polite.textContent, "Saved");
    const writes = polite.writes.text;
    advanceFrames(game, 10, 0.1);
    assertEquals(polite.writes.text, writes, "no second announcement");
    ui.toasts.show({ text: "Out of springs", kind: "danger" });
    game.advance(0.01);
    assertEquals(assertive.textContent, "Out of springs");
  } finally {
    test.game.stop();
  }
});

Deno.test("DOM: a .toy-toast.toy-panel with the kind class, localized key text; no live role", async () => {
  const test = createScreenTestUi();
  try {
    const { game, ui } = test;
    ui.toasts.show({ key: "toast.saved", kind: "warning" });
    await uiModulesLoaded(test.ui); // the toast code loads on demand (M22 §2.3)
    game.advance(0.01);
    const slot = ui.slot("toast") as FakeUiElement;
    const toast = slot.children[0];
    for (const name of ["toy-toast", "toy-panel", "toy-toast--warning"]) {
      assert(toast.classList.contains(name), name);
    }
    assertEquals(
      toast.querySelector("[data-toy-text]")!.getAttribute("data-toy-text"),
      "toast.saved",
    );
    assertEquals(toast.querySelector("[data-toy-text]")!.textContent, "Saved");
    assertEquals([slot.getAttribute("role"), slot.getAttribute("aria-live")], [null, null]);
  } finally {
    test.game.stop();
  }
});

Deno.test("A11Y-02, M22: every kind shows its sprite icon, decorative, before the text", async () => {
  const test = createScreenTestUi();
  try {
    const { game, ui } = test;
    for (const kind of ["info", "success", "warning", "danger"] as const) {
      ui.toasts.show({ text: kind, kind });
    }
    await uiModulesLoaded(test.ui); // the toast code loads on demand (M22 §2.3)
    game.advance(0.01);
    const slot = ui.slot("toast") as FakeUiElement;
    const iconOf = (toast: FakeUiElement) => {
      const icon = toast.children[0];
      assertEquals(icon.tagName.toLowerCase(), "toy-icon");
      assertEquals(icon.getAttribute("aria-hidden"), "true");
      assert(icon.classList.contains("toy-toast__icon"));
      return icon.getAttribute("name");
    };
    const toasts = slot.children.filter((child) => child.classList.contains("toy-toast"));
    assertEquals(toasts.map(iconOf), ["info", "check-circle", "alert-triangle"]);
    assertEquals(TOAST_ICONS, {
      info: "info",
      success: "check-circle",
      warning: "alert-triangle",
      danger: "x-circle",
    });
    advanceFrames(game, 40, 0.1);
    assertEquals(iconOf(slot.children[0]), "x-circle");
  } finally {
    test.game.stop();
  }
});

Deno.test("M22: a +n chip follows the visible toasts while some wait, and goes when none do", async () => {
  const test = createScreenTestUi();
  try {
    const { game, ui } = test;
    for (const text of ["one", "two", "three", "four", "five"]) ui.toasts.show({ text });
    await uiModulesLoaded(test.ui); // the toast code loads on demand (M22 §2.3)
    game.advance(0.01);
    const slot = ui.slot("toast") as FakeUiElement;
    const chip = () => slot.querySelector(".toy-toast-more");
    assertEquals(chip()?.textContent, "+2");
    assertEquals(chip()?.getAttribute("aria-hidden"), "true");
    assertEquals(slot.children.at(-1), chip(), "after the toasts");
    advanceFrames(game, 31, 0.1);
    assertEquals(chip(), null, "two left, both visible");
    const sheets = test.document.body!.querySelectorAll('style[data-toyart-css="toasts"]');
    assertEquals(sheets.length, 1);
  } finally {
    test.game.stop();
  }
});

Deno.test("M22: the progress line carries the duration and pauses with the timer", async () => {
  const test = createScreenTestUi();
  try {
    const { game, ui } = test;
    ui.toasts.show({ text: "Hover me", durationS: 4 });
    await uiModulesLoaded(test.ui); // the toast code loads on demand (M22 §2.3)
    game.advance(0.01);
    const toast = (ui.slot("toast") as FakeUiElement).children[0];
    assertEquals(toast.style.getPropertyValue("--toy-toast-duration"), "4s");
    assert(toast.querySelector(".toy-toast__progress") !== null);
    toast.dispatch("pointerenter");
    game.advance(0.01);
    assertEquals(toast.getAttribute("data-toy-paused"), "true");
    toast.dispatch("pointerleave");
    game.advance(0.01);
    assertEquals(toast.getAttribute("data-toy-paused"), "false");
  } finally {
    test.game.stop();
  }
});

Deno.test("dismiss and clear resolve closed; a queued toast leaves at once", async () => {
  const test = createScreenTestUi();
  try {
    const { game, ui } = test;
    const first = ui.toasts.show({ text: "first" });
    for (const text of ["b", "c"]) ui.toasts.show({ text });
    const queued = ui.toasts.show({ text: "queued" });
    await uiModulesLoaded(test.ui); // the toast code loads on demand (M22 §2.3)
    game.advance(0.01);
    queued.dismiss();
    assertEquals(ui.toasts.count, 3);
    await queued.closed;
    first.dismiss();
    game.advance(0.01);
    await first.closed;
    assertEquals(ui.toasts.count, 2);
    ui.toasts.clear();
    game.advance(0.01);
    assertEquals(ui.toasts.count, 0);
  } finally {
    test.game.stop();
  }
});

Deno.test("TAE9405: both text and key, neither, or a negative duration", () => {
  const test = createScreenTestUi();
  try {
    for (
      const options of [{ text: "a", key: "toast.saved" }, {}, { text: "a", durationS: -1 }]
    ) {
      assertThrows(() => test.ui.toasts.show(options), Error, "TAE9405");
    }
    assertEquals(test.ui.toasts.count, 0);
  } finally {
    test.game.stop();
  }
});
