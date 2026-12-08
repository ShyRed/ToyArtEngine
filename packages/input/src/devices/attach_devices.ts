/**
 * Connects DOM devices to a World's `input` Resource (browser Games only).
 *
 * Every adapter takes its targets from {@link DeviceTargets}, so nothing here touches `window`,
 * `document` or `navigator` (at module evaluation or later) and tests can pass fakes.
 *
 * Since M20 (§3.3) these adapters are slot 0's: the gamepad, keyboard and mouse adapters ask the
 * `localPlayers` Resource whether slot 0 reads a device right now (always while local co-op is off
 * or slot 0 plays alone without open joins), and haptics route `{ slot }` requests to that Local
 * Player's pad.
 *
 * @module
 */

import type { World } from "@toyart/core";
import { HapticsRuntime } from "../haptics.ts";
import { InputRuntime } from "../input_runtime.ts";
import { LocalPlayersResource } from "../local/local_players_resource.ts";
import type { DeviceTargets } from "./device_targets.ts";
import { attachGamepads } from "./gamepad.ts";
import { attachKeyboard } from "./keyboard.ts";
import { attachMouse } from "./mouse.ts";
import { touchControlsVisible } from "./touch_visibility.ts";
import { attachUiPointer } from "./ui_pointer.ts";

/**
 * Start feeding DOM device state into the World's input Resource and connect the `haptics`
 * Resource to the last-used gamepad and `targets.vibrate`. Sets `input.defaultDevice` to "touch"
 * when the on-screen touch controls will show (`touchControlsVisible`), else "keyboardMouse" (M05
 * §8.7), and passes `targets.keyboardScope` to the keyboard adapter. Returns detach (removes every
 * listener, stops a running haptic effect, restores "keyboardMouse").
 *
 * Since M18 (§12.3) touch input is not attached here: the touch controls and canvas gestures are
 * the lazy `@toyart/input/touch` runtime, which the engine loads when the controls become visible.
 */
export function attachDevices(world: World, targets: DeviceTargets): () => void {
  const input = slot0Runtime(world, "attachDevices");
  const local = slot0LocalPlayers(world, input);
  const { pointerLock, touchControls } = input.options;
  const touch = targets.overlay !== null &&
    touchControlsVisible(touchControls, targets.isTouchDevice);
  input.setDefaultDevice(touch ? "touch" : "keyboardMouse");
  const haptics: unknown = world.resource("haptics");
  const detachHaptics = haptics instanceof HapticsRuntime
    ? haptics.attachDevices({
      lastGamepad: () => {
        const index = local.slot0LastPad;
        return index < 0 ? null : targets.getGamepads()[index] ?? null;
      },
      gamepads: targets.getGamepads,
      vibrate: targets.vibrate,
      lastGamepadIndex: () => local.slot0LastPad,
      padOfSlot: (slot) => local.padOf(slot),
    })
    : () => {};
  const detachers = [
    detachHaptics,
    attachKeyboard(input, targets.keyboard, {
      scope: targets.keyboardScope,
      accept: () => local.slot0AcceptsKeyboard(),
    }),
    attachMouse(input, targets.pointer, {
      pointerLock,
      accept: () => local.slot0AcceptsMouse(),
    }),
    attachSlot0Gamepads(world, targets.getGamepads),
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

/**
 * Attaches slot 0's gamepad adapter alone (M20 §12.1: headless Games with
 * `devices.getGamepads`; `attachDevices` uses it too). Slot 0 reads the pads the `localPlayers`
 * Resource lets it read, and the pad it starts using becomes `localPlayers`' slot 0 pad (haptics,
 * pinning). Returns detach.
 */
export function attachSlot0Gamepads(
  world: World,
  getGamepads: DeviceTargets["getGamepads"],
): () => void {
  const input = slot0Runtime(world, "attachSlot0Gamepads");
  const local = slot0LocalPlayers(world, input);
  return attachGamepads(input, getGamepads, {
    deadzone: input.options.deadzone,
    onPadUsed: (index) => local.noteSlot0Pad(index),
    acceptPad: (index) => local.slot0AcceptsPad(index),
  });
}

/** The `input` Resource as the runtime createInputPlugin registers (TypeError otherwise). */
function slot0Runtime(world: World, site: string): InputRuntime {
  // world.resource throws TAE1202 when the input Plugin is missing.
  const resource: unknown = world.resource("input");
  if (!(resource instanceof InputRuntime)) {
    throw new TypeError(
      `${site}: the "input" Resource is not the one createInputPlugin registers.`,
    );
  }
  return resource;
}

/**
 * The World's `localPlayers` Resource; a detached one (slot 0 alone, no driver) when the World
 * stands in for a real one and has none (adapter tests).
 */
function slot0LocalPlayers(world: World, input: InputRuntime): LocalPlayersResource {
  const resource: unknown = world.resource("localPlayers");
  return resource instanceof LocalPlayersResource
    ? resource
    : new LocalPlayersResource({ phase: null }, input);
}
