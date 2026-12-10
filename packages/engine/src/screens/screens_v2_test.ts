/**
 * The default Screens v2 (UI-22, M22 contract §13): the title Screen's classes, icons, default
 * focus and backdrop (none headless, still at `low` with a frame-rate hold, live through the View
 * Override), the pause Screen's class, the settings side panel with its preview card, the Screens
 * rules mounted once, and the loading tips installed and cleared with the Screens.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { QualityLevel, ViewOverride } from "@toyart/render";
import type { UiRuntime } from "@toyart/ui";
import { createScreensTest } from "./screens_test_kit.ts";
import { DEFAULT_LOADING_TIPS, installLoadingTips, LOADING_TIP_S } from "./loading_tips.ts";

const CAMERA: ViewOverride = {
  position: { x: 0, y: 10, z: 10 },
  yawDeg: 0,
  pitchDeg: 45,
  projection: "perspective",
  fovDeg: 60,
  orthoHeight: 10,
  near: 0.1,
  far: 500,
};

/** A fake renderer at `quality` and a fake frame rate that record what the backdrop does. */
function fakeRenderer(quality: QualityLevel) {
  const overrides: (ViewOverride | null)[] = [];
  const holds = { taken: 0, released: 0 };
  return {
    overrides,
    holds,
    renderer: {
      quality,
      autoQuality: false,
      currentView: () => CAMERA,
      setViewOverride: (view: ViewOverride | null) => void overrides.push(view),
    },
    frameRate: {
      holdStill() {
        holds.taken += 1;
        return () => void (holds.released += 1);
      },
      requestFrame() {},
    },
  };
}

Deno.test("the title Screen: classes, icon items, default focus on Play, a plain backdrop headless", () => {
  using test = createScreensTest({ mainMenu: true });
  test.frame();
  const root = test.root("engine.menu.main");
  assert(root.classList.contains("toy-title"));
  assert(root.classList.contains("toy-title--none"), "headless Games get no live backdrop");
  const play = root.querySelector('[data-toy-action="play"]')!;
  assert(play.classList.contains("toy-button--icon"));
  assertEquals(play.querySelector("toy-icon")!.getAttribute("name"), "play");
  assertEquals(
    play.querySelector(".toy-button__label")!.getAttribute("data-toy-text"),
    "engine.menu.play",
  );
  assert(play.hasAttribute("data-toy-default-focus"));
  assertEquals(test.document.activeElement, play, "Play takes the focus");
  test.click("engine.menu.main", '[data-toy-action="settings"]');
  assertEquals(test.document.querySelectorAll("style[data-toyart-screens]").length, 1);
});

Deno.test("the title backdrop is still at low Quality and live above; closing returns the camera", () => {
  const low = fakeRenderer("low");
  {
    using test = createScreensTest({ mainMenu: true, ...low });
    test.frame(4);
    assert(test.root("engine.menu.main").classList.contains("toy-title--still"));
    assertEquals(low.holds.taken, 1, "the still backdrop holds the frame rate");
    test.game.ui.screens.pop();
    test.frame();
    assertEquals(low.holds.released, 1);
  }
  const high = fakeRenderer("high");
  using test = createScreensTest({ mainMenu: true, ...high });
  test.frame(4);
  assert(test.root("engine.menu.main").classList.contains("toy-title--live"));
  assert(high.overrides.length > 0 && high.overrides.at(-1) !== null, "the camera orbits");
  test.game.ui.screens.pop();
  test.frame();
  assertEquals(high.overrides.at(-1), null, "the game camera is back");
});

Deno.test("online the still title holds no frame rate, so the Room's Snapshots drain on Ticks", () => {
  const low = fakeRenderer("low");
  using test = createScreensTest({ mainMenu: true, roomStatus: "connected", ...low });
  frames(test, 4);
  assert(test.root("engine.menu.main").classList.contains("toy-title--still"));
  assertEquals(low.holds.taken, 0, "connected: the loop keeps working Frames and Ticks");
  assertEquals(low.overrides.length, 0, "a non-moving view of the game camera");
  test.room.setStatus("offline");
  frames(test, 4);
  assertEquals(low.holds.taken, 1, "offline again: the still hold comes back");
  test.room.setStatus("connecting");
  assertEquals(low.holds.released, 1, "a join that starts over the title releases it at once");
  frames(test, 4);
  assertEquals(low.holds.taken, 1);
});

/** Runs `count` Frames (one flush each; `frame(n)` is one Frame of n Ticks). */
function frames(test: { frame(): void }, count: number): void {
  for (let i = 0; i < count; i++) test.frame();
}

Deno.test("the pause Screen is toy-pause with icon items", () => {
  using test = createScreensTest();
  test.game.input.press("pause", { ticks: 1 });
  test.frame(2);
  const root = test.root("engine.menu.pause");
  assert(root.classList.contains("toy-pause"));
  const resume = root.querySelector('[data-toy-action="resume"]')!;
  assertEquals(resume.querySelector("toy-icon")!.getAttribute("name"), "play");
});

Deno.test("the settings Screen is a side panel with a preview card that a toggle opens", () => {
  using test = createScreensTest();
  test.screens.open("engine.menu.settings");
  test.frame();
  const root = test.root("engine.menu.settings");
  assert(root.classList.contains("toy-settings"));
  assert(root.classList.contains("toy-settings--side"));
  const card = root.querySelector(".toy-settings__preview")!;
  assert(card.querySelector(".toy-counter") !== null, "a sample HUD counter");
  assert(card.querySelector(".toy-settings__preview-line") !== null, "a sample dialogue line");
  assert(card.querySelector(".toy-button--primary") !== null, "a sample button");
  const toggle = card.querySelector(".toy-settings__preview-toggle")!;
  assertEquals(card.getAttribute("data-toy-collapsed"), "true");
  toggle.click();
  assertEquals(card.getAttribute("data-toy-collapsed"), "false");
  assertEquals(toggle.getAttribute("aria-expanded"), "true");
});

Deno.test("installLoadingTips sets the engine tips and clears them once; a double without the seam is skipped", () => {
  const calls: [readonly string[], number][] = [];
  const ui = { setLoadingTips: (tips: readonly string[], s: number) => calls.push([tips, s]) };
  const remove = installLoadingTips(ui as unknown as UiRuntime);
  remove();
  remove();
  assertEquals(calls, [[DEFAULT_LOADING_TIPS, LOADING_TIP_S], [[], LOADING_TIP_S]]);
  installLoadingTips({} as UiRuntime)();
  const custom: [readonly string[], number][] = [];
  installLoadingTips(
    {
      setLoadingTips: (tips: readonly string[], s: number) => custom.push([tips, s]),
    } as unknown as UiRuntime,
    ["game.tip.1"],
  );
  assertEquals(custom, [[["game.tip.1"], LOADING_TIP_S]]);
});
