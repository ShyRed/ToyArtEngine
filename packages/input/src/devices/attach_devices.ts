/**
 * Connects DOM devices to a World's `input` Resource (browser Games only).
 *
 * Every adapter takes its targets from {@link DeviceTargets}, so nothing here touches `window`,
 * `document` or `navigator` (at module evaluation or later) and tests can pass fakes.
 *
 * @module
 */

import type { World } from "@toyart/core";
import { HapticsRuntime } from "../haptics.ts";
import { InputRuntime } from "../input_runtime.ts";
import type { DeviceTargets } from "./device_targets.ts";
import { attachGamepads } from "./gamepad.ts";
import { attachKeyboard } from "./keyboard.ts";
import { attachMouse } from "./mouse.ts";
import { attachTouch } from "./touch.ts";
import { attachTouchControls } from "./touch_controls.ts";
import { attachUiPointer } from "./ui_pointer.ts";

/**
 * Start feeding DOM device state into the World's input Resource and connect the `haptics`
 * Resource to the last-used gamepad and `targets.vibrate`. Sets `input.defaultDevice` to "touch"
 * while the on-screen touch controls are shown, else "keyboardMouse" (M05 §8.7), and passes
 * `targets.keyboardScope` to the keyboard adapter. Returns detach (removes every listener and DOM
 * node, stops a running haptic effect, restores "keyboardMouse").
 */
export function attachDevices(world: World, targets: DeviceTargets): () => void {
  // world.resource throws TAE1202 when the input Plugin is missing.
  const resource: unknown = world.resource("input");
  if (!(resource instanceof InputRuntime)) {
    throw new TypeError(
      'attachDevices: the "input" Resource is not the one createInputPlugin registers.',
    );
  }
  const input = resource;
  const { deadzone, pointerLock, touchControls } = input.options;
  const controls = attachTouchControls(
    input,
    targets.overlay,
    touchControls,
    targets.isTouchDevice,
  );
  input.setDefaultDevice(controls.visible ? "touch" : "keyboardMouse");
  let lastPadIndex = -1;
  const haptics: unknown = world.resource("haptics");
  const detachHaptics = haptics instanceof HapticsRuntime
    ? haptics.attachDevices({
      lastGamepad: () => (lastPadIndex < 0 ? null : targets.getGamepads()[lastPadIndex] ?? null),
      gamepads: targets.getGamepads,
      vibrate: targets.vibrate,
    })
    : () => {};
  const onPadUsed = (index: number): void => {
    lastPadIndex = index;
  };
  const detachers = [
    detachHaptics,
    controls.detach,
    attachKeyboard(input, targets.keyboard, { scope: targets.keyboardScope }),
    attachMouse(input, targets.pointer, { pointerLock }),
    attachTouch(input, targets.pointer, { deadzone, onStick: controls.setStick }),
    attachGamepads(input, targets.getGamepads, { deadzone, onPadUsed }),
  ];
  if (targets.uiPointer !== undefined) detachers.push(attachUiPointer(input, targets.uiPointer));
  let attached = true;
  return () => {
    if (!attached) return;
    attached = false;
    for (let i = detachers.length - 1; i >= 0; i--) detachers[i]();
    input.resetDevices();
    input.setDefaultDevice("keyboardMouse");
  };
}
