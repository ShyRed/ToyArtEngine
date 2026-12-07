/**
 * Hold-to-toggle (A11Y-07; M18 contract §13.6): `input.toggleActions` names button Actions; with
 * `input.toggleMode` on (the `holdToToggle` setting) a press of such an Action flips its held
 * state: the first press is the pressed edge, the second the released edge. Readers see an
 * ordinary held Action (`held`, `heldFor`, `released`, value 1).
 *
 * Internal module: the options check runs in `resolveInputOptions`, the switch in `InputRuntime`.
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import { type ActionSlot, refreshDeviceHeld, setDeviceHeld } from "./input_slots.ts";
import { toggleActionsErrors } from "./toggle_actions_errors.ts";

/**
 * Checks `input.toggleActions` against the resolved Action and Axis names: every entry must name
 * a button Action. TAE3022 lists every problem at once.
 */
export function resolveToggleActions(
  names: unknown,
  actions: readonly string[],
  axes: readonly string[],
): readonly string[] {
  if (names === undefined) return [];
  if (!Array.isArray(names)) {
    throw toggleActionsErrors.toggleActionNotButton(
      { action: String(names), reason: "expected a list of Action names" },
      [{ path: "input.toggleActions", message: "expected a list of Action names" }],
    );
  }
  const problems: ValidationProblem[] = [];
  let first: { action: string; reason: string } | null = null;
  names.forEach((name: unknown, index) => {
    let reason: string | null = null;
    if (typeof name !== "string") reason = "not an Action name";
    else if (axes.includes(name)) reason = "it is an Axis, not a button Action";
    else if (!actions.includes(name)) reason = "no Action has this name";
    if (reason === null) return;
    first ??= { action: String(name), reason };
    problems.push({ path: `input.toggleActions[${index}]`, message: reason });
  });
  if (first !== null) throw toggleActionsErrors.toggleActionNotButton(first, problems);
  return [...new Set(names as string[])];
}

/** Releases every toggled Action of `slots` (`releaseAll`, devices detached). */
export function releaseToggled(slots: readonly ActionSlot[]): void {
  for (const slot of slots) if (slot.toggle) setDeviceHeld(slot, false);
}

/**
 * Turns hold-to-toggle on or off for `slots`. Turning it off hands each Action back to its
 * controls (released unless one is still down).
 */
export function setToggleSlots(slots: readonly ActionSlot[], on: boolean): void {
  for (const slot of slots) {
    if (slot.toggle === on) continue;
    slot.toggle = on;
    if (!on) refreshDeviceHeld(slot);
  }
}
