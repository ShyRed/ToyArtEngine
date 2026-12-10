/**
 * `__toyart.ui.openScreen` (QA-23, M22 contract §19.1) on a headless Game with the fake document:
 * the default title, pause and settings Screens, the loading screen frozen at 0.6 with one tip,
 * the HUD sample with fixed values, and the dialogue line revealed with its choices; the Level
 * display name key rule and an unknown screen.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { setLogLevel } from "@toyart/core";
import { uiRuntimeInternal } from "@toyart/ui";
import { advanceFrames, createTestUi } from "../../../ui/src/testing/ui_test_kit.ts";
import type { FakeUiDocument, FakeUiElement } from "../../../ui/src/testing/fake_dom.ts";
import {
  FROZEN_LOADING_FRACTION,
  frozenLoadingProgress,
  levelDisplayNameKey,
  type UiCaseScreen,
} from "./ui_case_states.ts";

setLogLevel("physics", "error"); // un-started test Games warn TAE6001 on every Tick

/**
 * A headless Game with automation, `screen` opened and a few Frames run. The default views load on
 * demand (Work Queue `ui-modules`, M22 §2.3), so it waits for them and runs a few more Frames, as
 * the visual runner's settle does in the browser.
 */
async function opened(screen: UiCaseScreen) {
  const test = createTestUi();
  const automation = await test.game.loadAutomation();
  test.document!.body.focus();
  await automation.ui.openScreen(screen);
  advanceFrames(test.game, 30);
  await uiRuntimeInternal(test.game.ui).modulesQueue.whenIdle();
  advanceFrames(test.game, 2);
  const root = test.document as FakeUiDocument;
  return {
    ...test,
    automation,
    find: (selector: string): FakeUiElement | null => root.querySelectorAll(selector)[0] ?? null,
    findAll: (selector: string): FakeUiElement[] => root.querySelectorAll(selector),
  };
}

Deno.test("levelDisplayNameKey: level.<tail> of a level.* Asset ID, else none", () => {
  assertEquals(levelDisplayNameKey("level.meadow-1"), "level.meadow-1");
  assertEquals(levelDisplayNameKey("referenceDiorama"), null);
  assertEquals(levelDisplayNameKey("level."), null);
  assertEquals(levelDisplayNameKey(null), null);
  assertEquals(frozenLoadingProgress(null).fraction, FROZEN_LOADING_FRACTION);
  assertEquals(frozenLoadingProgress("level.x").levelNameKey, "level.x");
  assert(!("levelNameKey" in frozenLoadingProgress(null)));
});

Deno.test("openScreen title, pause and settings open the default Screens", async () => {
  for (
    const [screen, name] of [
      ["title", "engine.menu.main"],
      ["pause", "engine.menu.pause"],
      ["settings", "engine.menu.settings"],
    ] as const
  ) {
    const test = await opened(screen);
    try {
      assertEquals(test.automation.ui().screens, [name], screen);
    } finally {
      test.game.stop();
    }
  }
});

Deno.test("openScreen loading: the loading screen stays at 60 % with one tip", async () => {
  const test = await opened("loading");
  try {
    const bar = test.find(".toy-loading__bar");
    assert(bar !== null, "the loading screen shows");
    assertEquals(bar.getAttribute("aria-valuenow"), "60");
    advanceFrames(test.game, 600); // ten seconds: neither the progress nor the tip moves
    assertEquals(test.find(".toy-loading__bar")!.getAttribute("aria-valuenow"), "60");
    const tip = test.find(".toy-loading__tip");
    assert(tip !== null && !tip.hasAttribute("hidden"), "one tip shows");
  } finally {
    test.game.stop();
  }
});

Deno.test("openScreen hud: five HUD kit widgets with fixed values", async () => {
  const test = await opened("hud");
  try {
    const widgets = test.findAll('[data-toy-ui-case="hud"]');
    assertEquals(widgets.length, 5);
    const counter = test.find(".toy-counter__value");
    assertEquals(counter?.textContent, "42 of 50 coins");
    assertEquals(test.find(".toy-timer__value")?.textContent, "2:05");
  } finally {
    test.game.stop();
  }
});

Deno.test("openScreen dialogue: the line is revealed and the choices show", async () => {
  const test = await opened("dialogue");
  try {
    assertEquals(test.automation.ui().screens, ["engine.kit.dialogue"]);
    const choices = test.findAll(".toy-dialog__actions button");
    assertEquals(choices.map((button) => button.getAttribute("data-toy-text")), [
      "automation.uiCase.yes",
      "automation.uiCase.no",
    ]);
    assertEquals(
      test.find(".toy-dialog__plate")?.getAttribute("data-toy-text"),
      "automation.uiCase.speaker",
    );
  } finally {
    test.game.stop();
  }
});

Deno.test("openScreen rejects an unknown screen", async () => {
  const test = createTestUi();
  try {
    const automation = await test.game.loadAutomation();
    await assertRejects(
      () => automation.ui.openScreen("credits" as UiCaseScreen),
      Error,
      "unknown screen",
    );
  } finally {
    test.game.stop();
  }
});
