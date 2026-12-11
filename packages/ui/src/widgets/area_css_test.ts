/**
 * Area style sheets (M22 contract §2.3): a lazy sheet mounts its pending rule at once, its text
 * once the module is in (counted by `ui-modules`), loads once per runtime for any number of
 * widgets, waits for the Overlay attach, and a failed load warns and drops the pending rule.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import { FakeUiDocument, type FakeUiElement } from "../testing/fake_dom.ts";
import { createDetachedUi, createTestUi, uiModulesLoaded } from "../testing/ui_test_kit.ts";
import { uiRuntimeInternal } from "../ui_runtime.ts";
import { type LazyAreaCss, mountAreaCss, mountLazyAreaCss } from "./area_css.ts";

/** A lazy sheet whose loads are counted. */
function countedSheet(text: Promise<string> | (() => Promise<string>)) {
  let loads = 0;
  const sheet: LazyAreaCss = {
    area: "test",
    load: () => {
      loads += 1;
      return typeof text === "function" ? text() : text;
    },
    pendingCss: ".pending { visibility: hidden; }",
  };
  return { sheet, loads: () => loads };
}

function sheetsOf(document: FakeUiDocument, area = "test"): FakeUiElement[] {
  return document.body.querySelectorAll(`style[data-toyart-css="${area}"]`) as FakeUiElement[];
}

Deno.test("a lazy sheet shows its pending rule, then its text, loaded once (ui-modules counts it)", async () => {
  const { game, ui, document } = createTestUi();
  try {
    const { sheet, loads } = countedSheet(Promise.resolve(".loaded { color: red; }"));
    const queue = uiRuntimeInternal(ui).modulesQueue;
    await uiModulesLoaded(ui);
    mountLazyAreaCss(ui, sheet);
    mountLazyAreaCss(ui, sheet);
    const sheets = sheetsOf(document!);
    assertEquals(sheets.length, 1);
    assertEquals(sheets[0].textContent, ".pending { visibility: hidden; }");
    assertEquals(queue.pending(), 1);
    await uiModulesLoaded(ui);
    assertEquals(sheets[0].textContent, ".loaded { color: red; }");
    mountLazyAreaCss(ui, sheet);
    assertEquals(loads(), 1);
    assertEquals(sheetsOf(document!).length, 1);
  } finally {
    game.stop();
  }
});

Deno.test("a sheet asked for before the Overlay attach mounts with the attach, with its text", async () => {
  const { game } = createTestUi({ document: null });
  const document = new FakeUiDocument();
  try {
    const { ui, internal, root } = createDetachedUi(game, document);
    const { sheet } = countedSheet(Promise.resolve(".loaded {}"));
    mountLazyAreaCss(ui, sheet);
    mountAreaCss(ui, "eager", ".eager {}");
    await uiModulesLoaded(ui);
    assertEquals(sheetsOf(document).length, 0, "nothing before the attach");
    internal.attachOverlay(root, null);
    internal.flushFrame();
    assertEquals(sheetsOf(document).map((style) => style.textContent), [".loaded {}"]);
    assertEquals(sheetsOf(document, "eager").length, 1);
    internal.dispose();
  } finally {
    game.stop();
  }
});

Deno.test("a failed load warns once and drops the pending rule", async () => {
  const { game, ui, document } = createTestUi();
  try {
    const { sheet } = countedSheet(() => Promise.reject(new Error("offline")));
    const logs = captureLogs();
    mountLazyAreaCss(ui, sheet);
    await uiModulesLoaded(ui);
    logs.dispose();
    assertEquals(logs.records.length, 1);
    assertEquals(sheetsOf(document!)[0].textContent, "");
  } finally {
    game.stop();
  }
});

Deno.test("headless (no document) a lazy sheet never loads", () => {
  const { game, ui } = createTestUi({ document: null });
  try {
    const { sheet, loads } = countedSheet(Promise.resolve(""));
    mountLazyAreaCss(ui, sheet);
    assertEquals(loads(), 0);
  } finally {
    game.stop();
  }
});
