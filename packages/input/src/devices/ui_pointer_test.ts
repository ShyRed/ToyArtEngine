import { assertEquals } from "@std/assert";
import { attachGamepads } from "./gamepad.ts";
import { attachUiPointer } from "./ui_pointer.ts";
import { createTestInput, FakeEventTarget, FakeGamepad } from "../testing/fakes.ts";
import type { GamepadLike } from "./device_targets.ts";

/** A test input whose Active Device is "gamepad", with the adapter on a fake Overlay root. */
function setup() {
  const t = createTestInput();
  const overlay = new FakeEventTarget();
  const pad = new FakeGamepad();
  const pads: GamepadLike[] = [pad];
  attachGamepads(t.input, () => pads, { deadzone: 0.15 });
  const detach = attachUiPointer(t.input, overlay);
  pad.set(9, true);
  t.frame(0);
  pad.set(9, false);
  t.frame(0);
  assertEquals(t.input.device, "gamepad");
  return { ...t, overlay, detach };
}

Deno.test("ui pointer: a mouse click in a menu switches to keyboardMouse at once, a tap to touch", () => {
  const t = setup();
  const version = t.input.deviceVersion;
  t.overlay.dispatch("pointerdown", { pointerType: "mouse", button: 0 });
  assertEquals(t.input.device, "keyboardMouse");
  assertEquals(t.input.deviceVersion, version + 1);
  t.overlay.dispatch("pointerdown", { pointerType: "touch" });
  assertEquals(t.input.device, "touch");
});

Deno.test("ui pointer: mouse motion switches only after 6 px within one Frame; detach stops it", () => {
  const t = setup();
  t.overlay.dispatch("pointermove", { pointerType: "mouse", movementX: 3, movementY: 0 });
  t.frame(0);
  t.overlay.dispatch("pointermove", { pointerType: "mouse", movementX: 3, movementY: 0 });
  assertEquals(t.input.device, "gamepad", "3 px per Frame is a bumped desk");
  t.overlay.dispatch("pointermove", { pointerType: "mouse", movementX: 0, movementY: 6 });
  assertEquals(t.input.device, "keyboardMouse");
  t.detach();
  t.overlay.dispatch("pointerdown", { pointerType: "touch" });
  assertEquals(t.input.device, "keyboardMouse");
});

Deno.test("ui pointer: a pointer down an engine control already handled is skipped", () => {
  const t = createTestInput();
  const overlay = new FakeEventTarget();
  // Registered first, like the touch controls inside the Overlay (they see the event before it bubbles).
  overlay.addEventListener("pointerdown", (event) => event.preventDefault());
  attachUiPointer(t.input, overlay);
  const version = t.input.deviceVersion;
  overlay.dispatch("pointerdown", { pointerType: "mouse" });
  assertEquals(t.input.deviceVersion, version);
});
