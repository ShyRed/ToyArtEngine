/**
 * UI sound events (UI-24, M22 contract §15.3): push emits `open`, menu moves emit `move` only when
 * focus moved, menuConfirm and pointer clicks on a Screen control emit `confirm` once, menuBack
 * emits `back` and the pop `close`; a stepped value control (Choice Stepper, slider) is one `move`
 * and menuConfirm on a Choice Stepper one `confirm`; unsubscribe and a throwing listener.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { defineScreen } from "./screens/define_screen.ts";
import { buttonList, createScreenTestUi, pressFor } from "./screens/screen_test_support.ts";
import type { FakeUiElement } from "./testing/fake_dom.ts";
import { createUiSounds, emitUiSound, type UiSoundEvent } from "./ui_sounds.ts";
import { choiceStepper } from "./widgets/choice_stepper.ts";
import { sliderControl } from "./widgets/slider_control.ts";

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

/** A Screen whose only group item is a Choice Stepper over three choices (no wrap). */
function stepperScreen(state: { value: string }) {
  return defineScreen({
    name: "soundStepper",
    doc: "One Choice Stepper in a group.",
    mount(host) {
      const stepper = choiceStepper(host.ui, {
        labelKey: "menu.language",
        choices: [
          { value: "a", key: "menu.resume" },
          { value: "b", key: "menu.language" },
          { value: "c", key: "menu.paused" },
        ],
        value: () => state.value,
        onChange: (value) => (state.value = value),
      });
      host.element.append(stepper.element);
      host.focusGroup(host.element);
    },
  });
}

Deno.test("a Choice Stepper: menuLeft/menuRight are one move, menuConfirm exactly one confirm", () => {
  const test = createScreenTestUi();
  try {
    const state = { value: "a" };
    test.ui.screens.push(stepperScreen(state));
    test.game.step(1);
    const heard: UiSoundEvent[] = [];
    test.ui.sounds.on((event) => heard.push(event));
    pressFor(test, "menuRight");
    assertEquals([state.value, heard], ["b", ["move"]]);
    pressFor(test, "menuLeft");
    assertEquals([state.value, heard], ["a", ["move", "move"]]);
    pressFor(test, "menuConfirm");
    assertEquals([state.value, heard], ["b", ["move", "move", "confirm"]]);
  } finally {
    test.game.stop();
  }
});

Deno.test("a slider: menuLeft/menuRight are one move each", () => {
  const test = createScreenTestUi();
  try {
    const state = { value: 50 };
    test.ui.screens.push(defineScreen({
      name: "soundSlider",
      doc: "One slider in a group.",
      mount(host) {
        const slider = sliderControl(host.ui, {
          labelKey: "menu.language",
          min: 0,
          max: 100,
          step: 10,
          value: () => state.value,
          onChange: (value) => (state.value = value),
        });
        host.element.append(slider.element);
        host.focusGroup(host.element);
      },
    }));
    test.game.step(1);
    const heard: UiSoundEvent[] = [];
    test.ui.sounds.on((event) => heard.push(event));
    pressFor(test, "menuRight");
    pressFor(test, "menuLeft");
    assertEquals([state.value, heard], [50, ["move", "move"]]);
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
