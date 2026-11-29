/**
 * Seconds to Ticks for the demo's Tick-counted timers (despawns, mouse pauses and bonk cooldowns):
 * counting Ticks instead of seconds keeps them deterministic, headless and in the browser.
 *
 * @module
 */

/**
 * The number of Ticks that cover `seconds` at the fixed Tick delta (at least 1): 0.27 s at 60 Hz is
 * 16 Ticks.
 */
export function ticksFor(seconds: number, fixedDelta: number): number {
  return Math.max(1, Math.round(seconds / fixedDelta));
}
