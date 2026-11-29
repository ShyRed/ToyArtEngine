/**
 * The menu safeguard (A11Y-01, M05 contract §8.4): no Binding change may leave `menuConfirm`,
 * `menuBack`, `menuUp` or `menuDown` without a Binding on a device kind that had one before the
 * change, so a keyboard-only or a gamepad-only Player can always move, confirm and leave a menu.
 * For the keyboardMouse kind only **keys** count: mouse buttons never reach menu Actions inside a
 * modal Screen (its backdrop hides the canvas the mouse adapter listens on).
 *
 * `rebind` reports a violation as a `reserved` conflict with `reservedBy: "menu"`; `set`, `reset`
 * and `applyPreset` throw TAE3016 before changing anything; `load` skips the override (warn).
 *
 * @module
 */

import { type Binding, bindingDevice, type BindingDeviceKind, isKeyCode } from "../bindings.ts";
import type { BindingConflict, BindingTarget } from "./conflicts.ts";

/** The menu targets the safeguard protects. */
export const MENU_SAFEGUARD_TARGETS: readonly string[] = [
  "menuConfirm",
  "menuBack",
  "menuUp",
  "menuDown",
];

const DEVICE_KINDS: readonly BindingDeviceKind[] = ["keyboardMouse", "gamepad", "touch"];

/** The last Binding of `device` in `list` that works in a menu (keyboardMouse: keys only), or null. */
function lastOfDevice(list: readonly Binding[], device: BindingDeviceKind): Binding | null {
  for (let i = list.length - 1; i >= 0; i--) {
    const binding = list[i];
    if (bindingDevice(binding) !== device) continue;
    if (device === "keyboardMouse" && !isKeyCode(binding)) continue;
    return binding;
  }
  return null;
}

/**
 * The safeguard violations of changing `target` from `before` to `after` (empty when it is not a
 * menu target or keeps a Binding on every device kind it had). Each violation names the target's
 * last Binding of the device kind it would lose.
 */
export function menuSafeguardViolations(
  target: string,
  before: readonly Binding[],
  after: readonly Binding[],
  context: string,
): BindingConflict[] {
  if (!MENU_SAFEGUARD_TARGETS.includes(target)) return [];
  const violations: BindingConflict[] = [];
  for (const device of DEVICE_KINDS) {
    const lost = lastOfDevice(before, device);
    if (lost === null || lastOfDevice(after, device) !== null) continue;
    violations.push({
      kind: "reserved",
      control: lost,
      target: target as BindingTarget,
      context,
      reservedBy: "menu",
    });
  }
  return violations;
}

/** A short text of violations for TAE3016 ("menuConfirm would lose its gamepad Binding"). */
export function describeViolations(violations: readonly BindingConflict[]): string {
  return violations
    .map((violation) =>
      `${violation.target} would lose its last ${bindingDevice(violation.control)} Binding`
    )
    .join(", ");
}
