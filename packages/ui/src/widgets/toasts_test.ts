/**
 * Toasts (UI-12, M05 contract §12.2, §18.8): at most three visible with a FIFO queue, the
 * length-scaled duration, timers on real time (`game.advance`) that also run during Tick Holds,
 * hover and focus pause, one announcement each (danger assertive), the DOM classes, dismiss,
 * clear, and TAE9405.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import type { FakeUiElement } from "../testing/fake_dom.ts";
import { advanceFrames } from "../testing/ui_test_kit.ts";
import { createScreenTestUi } from "../screens/screen_test_support.ts";
import { MAX_VISIBLE_TOASTS, TOAST_ICONS, toastDuration } from "./toasts.ts";

const visibleTexts = (slot: FakeUiElement) => slot.children.map((child) => child.textContent);

Deno.test("a toast shows in the next flush and expires after its time of real Frames", () => {
  const test = createScreenTestUi();
  try {
    const { game, ui } = test;
    ui.toasts.show({ text: "Saved" });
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

Deno.test("step() Frames have no real time: toasts never expire under step", () => {
  const test = createScreenTestUi();
  try {
    test.ui.toasts.show({ text: "Saved" });
    test.game.step(600);
    assertEquals(test.ui.toasts.count, 1);
  } finally {
    test.game.stop();
  }
});

Deno.test("at most three are visible; the rest wait in order and move up as toasts expire", () => {
  const test = createScreenTestUi();
  try {
    const { game, ui } = test;
    for (const text of ["one", "two", "three", "four", "five"]) ui.toasts.show({ text });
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

Deno.test("the duration grows with the text: max(durationS, 1 s + 0.06 s per character)", () => {
  assertEquals(toastDuration("Saved"), 3);
  assertEquals(toastDuration("x".repeat(50)), 4);
  assertEquals(toastDuration("x".repeat(50), 6), 6);
  const test = createScreenTestUi();
  try {
    const { game, ui } = test;
    ui.toasts.show({ text: "x".repeat(50) });
    game.advance(0.01);
    advanceFrames(game, 35, 0.1);
    assertEquals(ui.toasts.count, 1, "still readable after 3.5 s");
    advanceFrames(game, 6, 0.1);
    assertEquals(ui.toasts.count, 0);
  } finally {
    test.game.stop();
  }
});

Deno.test("hovering a toast or focus inside the toast layer pauses its timer", () => {
  const test = createScreenTestUi();
  try {
    const { game, ui, document } = test;
    ui.toasts.show({ text: "Hover me" });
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

Deno.test("toasts expire during Tick Holds (real time keeps going)", () => {
  const test = createScreenTestUi();
  try {
    const release = test.game.world.resource("time").hold("test");
    test.ui.toasts.show({ text: "Held" });
    advanceFrames(test.game, 35, 0.1);
    assertEquals(test.ui.toasts.count, 0);
    release();
  } finally {
    test.game.stop();
  }
});

Deno.test("each toast is announced once when it becomes visible; danger is assertive", () => {
  const test = createScreenTestUi();
  try {
    const { game, ui, document } = test;
    const polite = document.querySelectorAll('[data-toy-announce="polite"]')[0];
    const assertive = document.querySelectorAll('[data-toy-announce="assertive"]')[0];
    ui.toasts.show({ key: "toast.saved", kind: "success" });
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

Deno.test("DOM: a .toy-toast.toy-panel with the kind class, localized key text; no live role", () => {
  const test = createScreenTestUi();
  try {
    const { game, ui } = test;
    ui.toasts.show({ key: "toast.saved", kind: "warning" });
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

Deno.test("A11Y-02: success, warning and danger toasts show an icon (✓, !, ×); info shows none", () => {
  const test = createScreenTestUi();
  try {
    const { game, ui } = test;
    for (const kind of ["info", "success", "warning", "danger"] as const) {
      ui.toasts.show({ text: kind, kind });
    }
    game.advance(0.01);
    const slot = ui.slot("toast") as FakeUiElement;
    const icons = slot.children.map((toast) => {
      const icon = toast.querySelector(".toy-toast__icon");
      if (icon !== null) assertEquals(icon.getAttribute("aria-hidden"), "true");
      return icon?.textContent ?? null;
    });
    assertEquals(icons.slice(0, 3), [null, "✓", "!"]);
    assertEquals(TOAST_ICONS, { success: "✓", warning: "!", danger: "×" });
    advanceFrames(game, 40, 0.1);
    assertEquals(slot.children[0]?.querySelector(".toy-toast__icon")?.textContent, "×");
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
