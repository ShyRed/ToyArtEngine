/**
 * Binding Presets (A11Y-01, M05 contract §8.5): one-handed keyboard layouts and a left-half
 * gamepad layout. A preset replaces the Bindings of one device kind for the targets it lists;
 * other device kinds and unlisted targets keep theirs. A keyboardMouse preset keeps a target's
 * mouse Bindings (`Mouse.*`) unless its list for that target names a mouse control, so a one-handed
 * keyboard layout leaves mouse look and the wheel to the other hand (implementation note, §8.5).
 *
 * @module
 */

import { type Binding, bindingDevice, type BindingDeviceKind } from "../bindings.ts";

/** Replaces the Bindings of one device kind for the listed targets; other device kinds stay. */
export interface BindingPreset {
  readonly doc: string;
  readonly device: BindingDeviceKind;
  /** Target name -> canonical Binding strings (formatBinding form). */
  readonly bindings: Readonly<Record<string, readonly string[]>>;
}

/** The engine's Binding Presets ("default" is not listed: it equals bindings.reset()). */
export const BINDING_PRESETS: Readonly<
  Record<"keyboardLeftHand" | "keyboardRightHand" | "gamepadLeftHalf", BindingPreset>
> = {
  keyboardLeftHand: {
    doc: "Everything on the left half of the keyboard: WASD, Space, E, Shift, R/F/Q/T to look.",
    device: "keyboardMouse",
    bindings: {
      move: ["WASD"],
      jump: ["Space"],
      interact: ["KeyE"],
      dash: ["ShiftLeft"],
      pause: ["Escape"],
      look: ["2d:KeyR/KeyF/KeyQ/KeyT"],
      zoom: ["1d:KeyZ/KeyX"],
    },
  },
  keyboardRightHand: {
    doc:
      "Everything on the right half of the keyboard: arrows, right Shift, Enter, I/K/J/L to look.",
    device: "keyboardMouse",
    bindings: {
      move: ["Arrows"],
      jump: ["ShiftRight"],
      interact: ["Enter"],
      dash: ["ControlRight"],
      pause: ["Backspace"],
      look: ["2d:KeyI/KeyK/KeyJ/KeyL"],
      zoom: ["1d:KeyO/KeyP"],
    },
  },
  gamepadLeftHalf: {
    doc: "Everything on the left half of a gamepad: left stick, D-pad, left bumper and trigger.",
    device: "gamepad",
    bindings: {
      move: ["Gamepad.LeftStick"],
      look: ["Gamepad.DPad"],
      jump: ["Gamepad.L1"],
      interact: ["Gamepad.L2"],
      dash: ["Gamepad.LeftStickPress"],
      pause: ["Gamepad.Select"],
      menuConfirm: ["Gamepad.L1"],
      menuBack: ["Gamepad.L2", "Gamepad.Select"],
    },
  },
};

/** True for `Mouse.*` controls. */
function isMouse(binding: Binding): boolean {
  return typeof binding === "string" && binding.startsWith("Mouse.");
}

/**
 * The list a preset leaves for one target: Bindings of other device kinds, then the preset's
 * Bindings. For a keyboardMouse preset the target's mouse Bindings stay unless `replacements`
 * contains a mouse control.
 */
export function presetBindings(
  list: readonly Binding[],
  device: BindingDeviceKind,
  replacements: readonly Binding[],
): Binding[] {
  const replacesMouse = replacements.some(isMouse);
  const kept = list.filter((binding) =>
    bindingDevice(binding) !== device ||
    (device === "keyboardMouse" && isMouse(binding) && !replacesMouse)
  );
  return [...kept, ...replacements];
}
