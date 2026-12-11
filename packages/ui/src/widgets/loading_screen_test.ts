/**
 * The loading screen (UI-14, M05 contract §12.5), driven by real-time Frames (`game.advance`):
 * the 200 ms delay (a fast load never shows), the 300 ms minimum on a load ending at 210 ms, the
 * panel above an open Screen with `blocked` pushed, Screens inert and navigation stopped, focus
 * and announcements around it, progressbar values, and replacing or disabling the view.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { LoadProgress } from "@toyart/assets";
import type { LoadingProgress } from "./loading_screen.ts";
import type { FakeUiElement } from "../testing/fake_dom.ts";
import { uiRuntimeInternal } from "../ui_runtime.ts";
import { defineScreen } from "../screens/define_screen.ts";
import { buttonList, createScreenTestUi, focusedId } from "../screens/screen_test_support.ts";
import { LOADING_SCREEN_DELAY_S, LOADING_SCREEN_MIN_VISIBLE_S } from "./loading_screen.ts";
import { type TestUiOptions, uiModulesLoaded } from "../testing/ui_test_kit.ts";

const STEP_S = 0.01;

/** A loading source the test switches on and off (the default view loaded, M22 §2.3). */
async function loadingTest(options: TestUiOptions = {}) {
  const test = createScreenTestUi(options);
  const source: { progress: Readonly<LoadingProgress> | null } = { progress: null };
  uiRuntimeInternal(test.ui).setLoadingSource(() => source.progress);
  await uiModulesLoaded(test.ui);
  const panel = () =>
    (test.ui.slot("modal") as FakeUiElement).querySelector("[data-toy-loading]") as
      | FakeUiElement
      | null;
  return { ...test, source, panel };
}

const progress = (fraction: number): Readonly<LoadProgress> => ({
  loadedItems: Math.round(fraction * 4),
  totalItems: 4,
  loadedBytes: Math.round(fraction * 1000),
  totalBytes: 1000,
  fraction,
});

const menu = defineScreen({
  name: "title",
  doc: "A title Screen under the loading screen.",
  mount: (host) => void host.focusGroup(buttonList(host, ["play", "options"])),
});

Deno.test("the screen shows after 200 ms of loading; a faster load never shows", async () => {
  const test = await loadingTest();
  try {
    assertEquals([LOADING_SCREEN_DELAY_S, LOADING_SCREEN_MIN_VISIBLE_S], [0.2, 0.3]);
    test.source.progress = progress(0);
    for (let i = 0; i < 15; i++) test.game.advance(STEP_S);
    test.source.progress = null;
    for (let i = 0; i < 30; i++) test.game.advance(STEP_S);
    assertEquals(test.panel(), null, "a 150 ms load never shows");
    test.source.progress = progress(0);
    test.game.step(30);
    assertEquals(test.panel(), null, "step Frames have no real time");
    for (let i = 0; i < 19; i++) test.game.advance(STEP_S);
    assertEquals(test.panel(), null);
    test.game.advance(STEP_S);
    assert(test.panel() !== null, "shown at 200 ms");
  } finally {
    test.game.stop();
  }
});

Deno.test("a load ending at 210 ms keeps the screen for 300 ms (no flicker)", async () => {
  const test = await loadingTest();
  try {
    test.source.progress = progress(0.2);
    let frame = 0;
    const visible: number[] = [];
    for (; frame < 80; frame++) {
      if (frame === 21) test.source.progress = null; // the load ends at 210 ms
      test.game.advance(STEP_S);
      if (test.panel() !== null) visible.push(frame);
    }
    assertEquals(visible[0], 19, "shown in the Frame that reaches 200 ms");
    assert(visible.length >= 30, `visible for ${visible.length} Frames`);
    assert(visible.length <= 32);
    assertEquals(test.panel(), null);
  } finally {
    test.game.stop();
  }
});

Deno.test("above an open Screen: last child, blocked pushed, Screens inert, navigation stopped", async () => {
  const test = await loadingTest();
  try {
    const { game, ui, document, source } = test;
    ui.screens.push(menu);
    assertEquals(focusedId(document), "play");
    source.progress = progress(0.5);
    for (let i = 0; i < 25; i++) game.advance(STEP_S);
    const panel = test.panel()!;
    const slot = ui.slot("modal") as FakeUiElement;
    assertEquals(slot.children.at(-1), panel, "the slot's last child");
    assertEquals(game.input.contexts.top, "blocked");
    const titleRoot = document.querySelectorAll('[data-toy-screen="title"]')[0];
    assert(titleRoot.inert);
    game.input.press("menuDown");
    game.advance(STEP_S);
    game.input.release("menuDown");
    assertEquals(focusedId(document), "play", "no navigation under the loading screen");
    const late = ui.screens.push(defineScreen({
      name: "late",
      doc: "Pushed while loading.",
      mount: (host) => void buttonList(host, ["lateButton"]),
    }));
    assertEquals(slot.children.at(-1), panel, "a Screen pushed now goes below the panel");
    assert(document.querySelectorAll('[data-toy-screen="late"]')[0].inert);
    late.close();
    document.body.focus?.();
    source.progress = null;
    for (let i = 0; i < 40; i++) game.advance(STEP_S);
    assertEquals(test.panel(), null);
    assertEquals(game.input.contexts.top, "menu", "blocked released");
    assert(!titleRoot.inert, "inert removed");
    assertEquals(focusedId(document), "play", "the top Screen is focused again");
  } finally {
    test.game.stop();
  }
});

Deno.test("the default view: a named dialog, aria-busy, a progressbar written on change, the percentage", async () => {
  const test = await loadingTest();
  try {
    const { game, document, source } = test;
    const polite = document.querySelectorAll('[data-toy-announce="polite"]')[0];
    source.progress = progress(0);
    for (let i = 0; i < 20; i++) game.advance(STEP_S);
    const panel = test.panel()!;
    const dialog = panel.querySelector('[role="dialog"]')!;
    assertEquals(dialog.getAttribute("aria-busy"), "true");
    const title = dialog.querySelector("h2")!;
    assertEquals(dialog.getAttribute("aria-labelledby"), title.id);
    assertEquals(title.textContent, "Loading");
    assert(dialog.classList.contains("toy-loading"));
    assert(panel.querySelector(".toy-backdrop") !== null, "its own backdrop");
    assertEquals(polite.textContent, "Loading");
    const bar = dialog.querySelector(".toy-loading__bar")!;
    assertEquals(bar.getAttribute("role"), "progressbar");
    assertEquals([bar.getAttribute("aria-valuemin"), bar.getAttribute("aria-valuemax")], [
      "0",
      "100",
    ]);
    assertEquals(bar.getAttribute("aria-valuenow"), "0");
    source.progress = progress(0.5);
    game.advance(STEP_S);
    assertEquals(bar.getAttribute("aria-valuenow"), "50");
    const percent = dialog.querySelector(".toy-loading__percent")!;
    assertEquals(
      percent.textContent,
      new Intl.NumberFormat("en", { style: "percent" }).format(0.5),
    );
    const writes = bar.writes.attributes;
    source.progress = { ...progress(0.5) }; // a new report with the same percentage
    game.advance(STEP_S);
    assertEquals(bar.writes.attributes, writes, "unchanged values write nothing");
    source.progress = null;
    for (let i = 0; i < 40; i++) game.advance(STEP_S);
    assertEquals(polite.textContent, "Loaded");
  } finally {
    test.game.stop();
  }
});

Deno.test("a factory replaces the view (stacking and blocked still apply); false disables it", async () => {
  const updates: number[] = [];
  let disposed = 0;
  const custom = await loadingTest({
    ui: {
      loadingScreen: (element) => {
        element.setAttribute("class", "my-loading");
        return { update: (p) => void updates.push(p.fraction), dispose: () => void disposed++ };
      },
    },
  });
  try {
    custom.source.progress = progress(0.25);
    for (let i = 0; i < 20; i++) custom.game.advance(STEP_S);
    assert(custom.panel()!.querySelector(".my-loading") !== null);
    assertEquals(custom.game.input.contexts.top, "blocked");
    assertEquals(updates, [0.25]);
    custom.source.progress = null;
    for (let i = 0; i < 40; i++) custom.game.advance(STEP_S);
    assertEquals(disposed, 1);
  } finally {
    custom.game.stop();
  }
  const disabled = await loadingTest({ ui: { loadingScreen: false } });
  try {
    disabled.source.progress = progress(0.25);
    for (let i = 0; i < 60; i++) disabled.game.advance(STEP_S);
    assertEquals(disabled.panel(), null);
    assertEquals(disabled.game.input.contexts.stack, ["gameplay"]);
  } finally {
    disabled.game.stop();
  }
});

Deno.test("the default view loads on demand: setting the source starts it, the screen waits for it", async () => {
  const test = createScreenTestUi();
  try {
    const queue = uiRuntimeInternal(test.ui).modulesQueue;
    await uiModulesLoaded(test.ui);
    const before = queue.completed();
    let loading: Readonly<LoadingProgress> | null = progress(0);
    uiRuntimeInternal(test.ui).setLoadingSource(() => loading);
    assertEquals(queue.pending(), 1, "the view module loads with the source");
    for (let i = 0; i < 25; i++) test.game.advance(STEP_S);
    const panel = () =>
      (test.ui.slot("modal") as FakeUiElement).querySelector("[data-toy-loading]");
    assertEquals(panel(), null, "not shown before the view is in");
    await uiModulesLoaded(test.ui);
    test.game.advance(STEP_S);
    assert(panel() !== null, "shown in the first Frame after the view arrived");
    assertEquals(queue.completed(), before + 1);
    loading = null;
  } finally {
    test.game.stop();
  }
});

Deno.test("a Game's view never loads the default one", async () => {
  const test = createScreenTestUi({
    ui: { loadingScreen: () => ({ update() {}, dispose() {} }) },
  });
  try {
    const queue = uiRuntimeInternal(test.ui).modulesQueue;
    await uiModulesLoaded(test.ui);
    const before = queue.completed();
    uiRuntimeInternal(test.ui).setLoadingSource(() => null);
    assertEquals([queue.pending(), queue.completed()], [0, before]);
  } finally {
    test.game.stop();
  }
});

Deno.test("the default view shows the Loading Phase's text (M21 §9.1)", async () => {
  const test = await loadingTest();
  try {
    test.source.progress = progress(0.5);
    for (let i = 0; i < 20; i++) test.game.advance(STEP_S);
    const phase = () => test.panel()!.querySelector(".toy-loading__phase")!;
    assertEquals(phase().textContent, "", "no phase while Assets load");
    test.source.progress = { ...progress(1), phase: "engine.loading.baking" };
    test.game.advance(STEP_S);
    assertEquals(phase().textContent, "Painting the toys…");
    assertEquals(phase().getAttribute("data-toy-text"), "engine.loading.baking");
    test.source.progress = { ...progress(1), phase: "engine.loading.warmingUp" };
    test.game.advance(STEP_S);
    assertEquals(phase().textContent, "Getting ready…");
  } finally {
    test.game.stop();
  }
});
