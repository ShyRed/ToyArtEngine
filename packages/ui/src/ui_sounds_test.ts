/**
 * UI sound events (UI-24, M22 contract §15.3): push emits `open`, menu moves emit `move` only when
 * focus moved, menuConfirm and pointer clicks on a Screen control emit `confirm` once, menuBack
 * emits `back` and the pop `close`; unsubscribe and a throwing listener.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { defineScreen } from "./screens/define_screen.ts";
import { buttonList, createScreenTestUi, pressFor } from "./screens/screen_test_support.ts";
import type { FakeUiElement } from "./testing/fake_dom.ts";
import { createUiSounds, emitUiSound, type UiSoundEvent } from "./ui_sounds.ts";

const menu = defineScreen({
  name: "soundMenu",
  doc: "Two buttons in one vertical group, dismissible.",
  dismissible: true,
  mount: (host) => void host.focusGroup(buttonList(host, ["first", "second"]), { wrap: false }),
});

Deno.test("menu navigation emits open, move, confirm, back and close", () => {
  const test = createScreenTestUi();
  try {
    const heard: UiSoundEvent[] = [];
    test.ui.sounds.on((event) => heard.push(event));
    test.ui.screens.push(menu);
    assertEquals(heard, ["open"]);
    pressFor(test, "menuDown");
    assertEquals(heard, ["open", "move"]);
    pressFor(test, "menuDown");
    assertEquals(heard, ["open", "move"], "no move sound when focus stays at the end");
    pressFor(test, "menuConfirm");
    assertEquals(heard, ["open", "move", "confirm"], "the click of menuConfirm is one confirm");
    pressFor(test, "menuBack");
    assertEquals(heard, ["open", "move", "confirm", "back", "close"]);
  } finally {
    test.game.stop();
  }
});

Deno.test("a pointer click on a control inside a Screen emits confirm; outside a Screen nothing", () => {
  const test = createScreenTestUi();
  try {
    const heard: UiSoundEvent[] = [];
    test.ui.screens.push(menu);
    test.game.step(1);
    test.ui.sounds.on((event) => heard.push(event));
    const second = test.document.body!.querySelector("#second") as FakeUiElement;
    second.click();
    assertEquals(heard, ["confirm"]);
    const loose = test.document.createElement("button");
    test.ui.mount("top-left", loose);
    (loose as FakeUiElement).click();
    assertEquals(heard, ["confirm"], "a HUD button outside any Screen is silent");
  } finally {
    test.game.stop();
  }
});

Deno.test("unsubscribe stops a listener; a throwing listener does not stop the others", () => {
  const sounds = createUiSounds();
  const heard: string[] = [];
  const off = sounds.on(() => {
    throw new Error("broken");
  });
  sounds.on((event) => heard.push(event));
  emitUiSound({ sounds }, "move");
  off();
  emitUiSound({ sounds }, "open");
  assertEquals(heard, ["move", "open"]);
  emitUiSound({}, "move"); // a test double without ui.sounds is a no-op
});
