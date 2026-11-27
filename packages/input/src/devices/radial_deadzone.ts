/**
 * Radial stick deadzone, rescaled (INP-02): shared by the gamepad sticks and the touch stick.
 *
 * @module
 */

import type { Vec2 } from "@toyart/core";

/**
 * Write the deadzoned value of a raw stick vector into `out` (no allocation). Lengths below
 * `deadzone` become 0; the rest is rescaled so the output length runs from 0 at the deadzone edge
 * to 1 at full tilt, keeping the direction. The output length never exceeds 1.
 */
export function applyRadialDeadzone(x: number, y: number, deadzone: number, out: Vec2): Vec2 {
  const length = Math.hypot(x, y);
  if (!(length > deadzone) || length === 0) {
    out.x = 0;
    out.y = 0;
    return out;
  }
  const rescaled = Math.min(1, (length - deadzone) / (1 - deadzone));
  const scale = rescaled / length;
  out.x = x * scale;
  out.y = y * scale;
  return out;
}
