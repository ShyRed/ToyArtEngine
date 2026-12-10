/**
 * The loading screen v2 (UI-22, M22 contract §13.3): the Level's display name, one loading tip at
 * a time that changes every interval of real time, the next load starting at the next tip, no tip
 * change with reduced motion, no tip row without tips, and the loading rules mounted once.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { LoadingProgress } from "./loading_screen.ts";
import type { FakeUiElement } from "../testing/fake_dom.ts";
import { uiRuntimeInternal } from "../ui_runtime.ts";
import { createScreenTestUi } from "../screens/screen_test_support.ts";
import { uiModulesLoaded } from "../testing/ui_test_kit.ts";
import { LoadingTipCycle } from "./loading_tip_cycle.ts";

const STEP_S = 0.05;
const TIPS = ["tip.a", "tip.b", "tip.c"];

function loading(): Readonly<LoadingProgress> {
  return { loadedItems: 1, totalItems: 4, loadedBytes: 1, totalBytes: 4, fraction: 0.25 };
}

/** A loading screen with three tips every second (the default view loaded, M22 §2.3). */
async function tipsTest() {
  const test = createScreenTestUi();
  const source: { progress: Readonly<LoadingProgress> | null } = { progress: null };
  const internal = uiRuntimeInternal(test.ui);
  internal.setLoadingSource(() => source.progress);
  internal.setLoadingTips(TIPS, 1);
  await uiModulesLoaded(test.ui);
  const panel = () =>
    (test.ui.slot("modal") as FakeUiElement).querySelector("[data-toy-loading]") as
      | FakeUiElement
      | null;
  const tip = () => panel()?.querySelector(".toy-loading__tip") as FakeUiElement | null;
  const tipKey = () =>
    tip()?.hasAttribute("hidden") === false
      ? panel()!.querySelector(".toy-loading__tip-text")!.getAttribute("data-toy-text")
      : null;
  const advance = (seconds: number) => {
    for (let s = 0; s < seconds - 1e-9; s += STEP_S) test.game.advance(STEP_S);
  };
  return { ...test, internal, source, panel, tipKey, advance };
}

Deno.test("a tip shows with the loading screen and changes every interval", async () => {
  const test = await tipsTest();
  try {
    test.source.progress = loading();
    test.advance(0.3);
    assert(test.panel() !== null, "the loading screen is up");
    assertEquals(test.tipKey(), "tip.a");
    test.advance(1);
    assertEquals(test.tipKey(), "tip.b");
    test.advance(1);
    assertEquals(test.tipKey(), "tip.c");
    test.source.progress = null;
    test.advance(0.5);
    assertEquals(test.panel(), null);
    test.source.progress = loading();
    test.advance(0.3);
    assertEquals(test.tipKey(), "tip.b", "the next load starts at the next tip");
  } finally {
    test.game.stop();
  }
});

Deno.test("with reduced motion the tip stays until the next load", async () => {
  const test = await tipsTest();
  try {
    test.internal.setReduceMotion(true);
    test.source.progress = loading();
    test.advance(0.3);
    assertEquals(test.tipKey(), "tip.a");
    test.advance(3);
    assertEquals(test.tipKey(), "tip.a");
  } finally {
    test.game.stop();
  }
});

Deno.test("no tips hide the tip row; the Level's display name shows when given", async () => {
  const test = await tipsTest();
  try {
    test.internal.setLoadingTips([], 1);
    test.source.progress = { ...loading(), levelNameKey: "level.meadow" };
    test.advance(0.3);
    assertEquals(test.tipKey(), null);
    const level = test.panel()!.querySelector(".toy-loading__level")!;
    assertEquals(level.hasAttribute("hidden"), false);
    assertEquals(level.getAttribute("data-toy-text"), "level.meadow");
    test.source.progress = loading();
    test.advance(STEP_S);
    assertEquals(level.hasAttribute("hidden"), true, "a Level without a name shows none");
    const overlay = test.ui.layer("modal")!.parentElement as FakeUiElement;
    assertEquals(overlay.querySelectorAll("style[data-toyart-loading]").length, 1);
  } finally {
    test.game.stop();
  }
});

Deno.test("the tip cycle ignores a bad interval and a single tip never changes", () => {
  const cycle = new LoadingTipCycle();
  cycle.set(["only"], 1);
  cycle.start();
  assertEquals(cycle.advance({ realDelta: 5 }, false), false);
  assertEquals(cycle.current, "only");
  cycle.set(TIPS, Number.NaN);
  cycle.start();
  assertEquals(cycle.advance({ realDelta: 5 }, false), false, "no interval: no change");
  cycle.set([], 1);
  cycle.start();
  assertEquals(cycle.current, null);
});
