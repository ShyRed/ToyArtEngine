/**
 * The input device attribute (UI-22, M22 contract §13.4): `data-toy-input` on the Overlay root
 * follows keydown, mouse and touch pointerdown, and the Menu Input's Active Device (gamepad); it
 * is written only on change and removed on dispose. A Screen opened by gamepad shows the ring on
 * its default control at once.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import {
  INITIAL_INPUT_DEVICE,
  INPUT_DEVICE_ATTRIBUTE,
  InputDeviceAttribute,
  inputDeviceOfActiveDevice,
  inputDeviceOfEvent,
} from "./input_device_attribute.ts";
import { defineScreen } from "./screens/define_screen.ts";
import { FOCUS_RING_CLASS } from "./screens/screen_focus.ts";
import { buttonList, createScreenTestUi } from "./screens/screen_test_support.ts";
import { FakeUiDocument, type FakeUiElement } from "./testing/fake_dom.ts";

Deno.test("events and Active Devices map to an InputDevice", () => {
  assertEquals(inputDeviceOfEvent({ type: "keydown" }), "keyboard");
  assertEquals(inputDeviceOfEvent({ type: "pointerdown", pointerType: "mouse" }), "pointer");
  assertEquals(inputDeviceOfEvent({ type: "pointerdown", pointerType: "pen" }), "pointer");
  assertEquals(inputDeviceOfEvent({ type: "pointerdown", pointerType: "touch" }), "touch");
  assertEquals(inputDeviceOfEvent({ type: "focusin" }), null);
  assertEquals(inputDeviceOfActiveDevice("gamepad"), "gamepad");
  assertEquals(inputDeviceOfActiveDevice("touch"), "touch");
  assertEquals(inputDeviceOfActiveDevice("keyboardMouse"), null);
  assertEquals(inputDeviceOfActiveDevice("none"), null);
});

Deno.test("the attribute follows DOM events on the container and writes only on change", () => {
  const document = new FakeUiDocument();
  const container = document.createElement("div");
  const root = document.createElement("div");
  const canvas = document.createElement("canvas");
  container.append(canvas, root);
  document.body.append(container);
  const attribute = new InputDeviceAttribute(root, container);
  assertEquals(root.getAttribute(INPUT_DEVICE_ATTRIBUTE), INITIAL_INPUT_DEVICE);
  canvas.dispatch("keydown", { key: "ArrowDown" });
  assertEquals(root.getAttribute(INPUT_DEVICE_ATTRIBUTE), "keyboard");
  const writes = root.writes.attributes;
  canvas.dispatch("keydown", { key: "ArrowUp" });
  assertEquals(root.writes.attributes, writes, "no write without a change");
  canvas.dispatch("pointerdown", { pointerType: "touch" });
  assertEquals(attribute.device, "touch");
  canvas.dispatch("pointerdown", { pointerType: "mouse" });
  assertEquals(root.getAttribute(INPUT_DEVICE_ATTRIBUTE), "pointer");
  attribute.noteActiveDevice("gamepad");
  assertEquals(root.getAttribute(INPUT_DEVICE_ATTRIBUTE), "gamepad");
  attribute.noteActiveDevice("gamepad");
  canvas.dispatch("keydown", { key: "Enter" });
  assertEquals(root.getAttribute(INPUT_DEVICE_ATTRIBUTE), "keyboard");
  attribute.dispose();
  assertEquals(root.getAttribute(INPUT_DEVICE_ATTRIBUTE), null);
  canvas.dispatch("pointerdown", { pointerType: "touch" });
  assertEquals(root.getAttribute(INPUT_DEVICE_ATTRIBUTE), null, "no listener after dispose");
});

Deno.test("the attached Overlay root carries data-toy-input from the Screens part", () => {
  const test = createScreenTestUi();
  try {
    const root = test.document.querySelectorAll("[data-toyart-overlay]")[0];
    assertEquals(root.getAttribute(INPUT_DEVICE_ATTRIBUTE), INITIAL_INPUT_DEVICE);
    root.dispatch("keydown", { key: "Tab" });
    assertEquals(root.getAttribute(INPUT_DEVICE_ATTRIBUTE), "keyboard");
    const rings = () => root.querySelectorAll("style[data-toyart-focus-ring]");
    assertEquals(rings().length, 0, "no rules before the first Screen");
    test.ui.screens.push(menu);
    test.ui.screens.push(menu);
    test.game.step(1);
    assertEquals(rings().length, 1, "the first Screen adds the focus ring rules once");
    const css = rings()[0].textContent ?? "";
    assert(css.includes('[data-toy-input="keyboard"] :focus'), "keyboard: every focus rings");
    assert(css.includes(":focus:not(:focus-visible)"), "pointer: only focus-visible rings");
  } finally {
    test.game.stop();
  }
});

const menu = defineScreen({
  name: "padMenu",
  doc: "Two buttons; the default is #second.",
  defaultFocus: "#second",
  mount: (host) => void host.focusGroup(buttonList(host, ["first", "second"])),
});

Deno.test("a Screen opened by gamepad shows the ring on its default control at once", () => {
  const test = createScreenTestUi();
  try {
    const stop = test.ui.screens.openOn("pause", menu, { touchButton: false });
    (test.ui.layer("world") as FakeUiElement).dispatch("pointerdown");
    const runtime = test.game.input as unknown as { noteDevice(device: string): void };
    runtime.noteDevice("gamepad");
    test.game.input.press("pause");
    test.game.step(1);
    test.game.input.release("pause");
    test.game.step(1);
    const active = test.document.activeElement as FakeUiElement;
    assertEquals(active.id, "second");
    assert(active.classList.contains(FOCUS_RING_CLASS), "the ring shows on the default control");
    const root = test.document.querySelectorAll("[data-toyart-overlay]")[0];
    assertEquals(root.getAttribute(INPUT_DEVICE_ATTRIBUTE), "gamepad");
    stop();
  } finally {
    test.game.stop();
  }
});
