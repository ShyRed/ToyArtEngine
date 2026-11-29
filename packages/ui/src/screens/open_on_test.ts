/**
 * `ui.screens.openOn` (UI-11, M05 contract §11.2): the Action's pressed edge, pointer-lock exits
 * the Player caused (engine-caused exits, exits under an open Screen or a block context, and the
 * option off are ignored), fullscreen exits, opt-in window blur, the touch pause button, and the
 * stop function.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { FakeUiElement } from "../testing/fake_dom.ts";
import { uiRuntimeInternal } from "../ui_runtime.ts";
import { defineScreen } from "./define_screen.ts";
import { buttonList, createScreenTestUi, pressFor } from "./screen_test_support.ts";

const pauseScreen = defineScreen({
  name: "pause",
  doc: "Test pause menu.",
  mount: (host) => void buttonList(host, ["resume"]),
});

Deno.test("only pointer-lock exits the Player caused open the Screen", () => {
  const test = createScreenTestUi();
  try {
    const internal = uiRuntimeInternal(test.ui);
    test.ui.screens.openOn("pause", pauseScreen, { touchButton: false });
    internal.pointerLockLost("engine");
    assertEquals(test.ui.screens.names, [], "an engine-caused exit is ignored");
    const release = test.game.input.contexts.push("blocked", { reason: "console" });
    internal.pointerLockLost("player");
    assertEquals(test.ui.screens.names, [], "ignored while a block context is on top");
    release();
    internal.pointerLockLost("player");
    assertEquals(test.ui.screens.names, ["pause"]);
    internal.pointerLockLost("player");
    assertEquals(test.ui.screens.names, ["pause"], "ignored while a Screen is open");
  } finally {
    test.game.stop();
  }
});

Deno.test("fullscreen exits open by default; window blur only when opted in; options can turn both off", () => {
  const test = createScreenTestUi();
  try {
    const internal = uiRuntimeInternal(test.ui);
    const stop = test.ui.screens.openOn("pause", pauseScreen, { touchButton: false });
    internal.windowBlurred();
    assertEquals(test.ui.screens.names, [], "blur is opt-in");
    internal.fullscreenLeft();
    assertEquals(test.ui.screens.names, ["pause"]);
    test.ui.screens.pop();
    stop();
    test.ui.screens.openOn("pause", pauseScreen, {
      touchButton: false,
      onFullscreenExit: false,
      onPointerLockExit: false,
      onWindowBlur: true,
    });
    internal.fullscreenLeft();
    internal.pointerLockLost("player");
    assertEquals(test.ui.screens.names, []);
    internal.windowBlurred();
    assertEquals(test.ui.screens.names, ["pause"]);
  } finally {
    test.game.stop();
  }
});

Deno.test("the touch pause button sits in top-right, is named, pushes the Screen and leaves with stop", () => {
  const test = createScreenTestUi();
  try {
    const stop = test.ui.screens.openOn("pause", pauseScreen);
    const slot = test.ui.slot("top-right") as FakeUiElement;
    const button = slot.querySelector(".toy-pause-button")!;
    assert(button !== null);
    assert(button.classList.contains("toy-icon-button"));
    assertEquals(button.getAttribute("type"), "button");
    assertEquals(button.getAttribute("aria-label"), "Pause");
    assertEquals(button.querySelector("svg")?.getAttribute("aria-hidden"), "true");
    button.click();
    assertEquals(test.ui.screens.names, ["pause"]);
    assertEquals(test.ui.lastActivation, "pointer");
    button.click();
    assertEquals(test.ui.screens.names, ["pause"], "a modal top blocks it");
    test.ui.screens.pop();
    stop();
    assertEquals(slot.querySelector(".toy-pause-button"), null);
    pressFor(test, "pause");
    assertEquals(test.ui.screens.names, [], "the Action trigger is gone too");
  } finally {
    test.game.stop();
  }
});

Deno.test("touchButton: false mounts no button; a non-modal top lets openOn open", () => {
  const test = createScreenTestUi();
  try {
    test.ui.screens.openOn("pause", pauseScreen, { touchButton: false });
    assertEquals(test.document.querySelectorAll(".toy-pause-button").length, 0);
    const hud = defineScreen({
      name: "hud",
      doc: "Non-modal.",
      modal: false,
      context: null,
      slot: "top",
      mount: () => {},
    });
    test.ui.screens.push(hud);
    pressFor(test, "pause");
    assertEquals(test.ui.screens.names, ["hud", "pause"]);
    const hudRoot = test.document.querySelectorAll('[data-toy-screen="hud"]')[0];
    assertEquals(hudRoot.getAttribute("role"), "region");
    assert(hudRoot.inert, "the Screen below the modal one is inert");
  } finally {
    test.game.stop();
  }
});
