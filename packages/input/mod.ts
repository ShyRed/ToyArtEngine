/**
 * @toyart/input: Device-independent, action-based input for keyboard + mouse, gamepad and touch.
 *
 * Responsibilities:
 * - Devices: keyboard, mouse (incl. pointer lock), gamepad via the Gamepad API (rumble where
 *   supported), touch.
 * - Named actions (`jump`) and axes (`move`) bound to device inputs.
 * - Stacked binding contexts (`gameplay`, `menu`, `editor`); the top context consumes input first.
 * - Runtime rebinding persisted per player.
 * - Device-aware glyphs so UI can show the right button for the active device.
 *
 * Status: stub. See README.md for what this package must not do.
 *
 * @module
 */

import type { PackageInfo } from "@toyart/core";

/** Placeholder describing this package until real features land. */
export const inputInfo: PackageInfo = {
  name: "@toyart/input",
  version: "0.0.0",
  dependsOn: ["@toyart/core"],
};
