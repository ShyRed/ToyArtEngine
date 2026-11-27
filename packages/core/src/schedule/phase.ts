/**
 * Phases (CORE-04): the fixed order Systems run in each Frame.
 *
 * @module
 */

/** Every phase in execution order. */
export const PHASES = [
  "input",
  "preTick",
  "tick",
  "postTick",
  "preRender",
  "render",
  "postRender",
] as const;
/** One phase name. */
export type Phase = typeof PHASES[number];
/** Run 0..maxCatchUpTicks times per Frame at the fixed Tick rate. */
export type TickPhase = "preTick" | "tick" | "postTick";
/** Run once per Frame. */
export type FramePhase = Exclude<Phase, TickPhase>;
