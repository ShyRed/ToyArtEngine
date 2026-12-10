/**
 * The Tick counts of `rooms.e2e.ts` step 1 (M24 §6.4, implementation note (CI)): the settle before
 * A's walk and the walk itself, as Ticks of the page's client simulation (`TICKS_PER_SECOND`,
 * 60 Hz), not the server's 20 Hz Ticks. Not a test file.
 *
 * @module
 */

import { TICKS_PER_SECOND } from "./simulation_waits.ts";

/** Ticks both pages settle for before the walk: 1.5 s of simulation each, the old wall-clock wait. */
export const ROOMS_SETTLE_TICKS = 1.5 * TICKS_PER_SECOND;

/**
 * Ticks of A the walk right is held for: 1.75 s of simulation, about 12 m at the platformer's 7 m/s
 * from x = -5, short of the course's first gap at x = 10 even with a few late Frames (at most 5
 * Ticks each), and long enough that B, sampling once per slow SwiftShader Frame, has the 10 judged
 * Tick steps `jitterProblems` needs. 40 Ticks (0.67 s) gave B only 8 (run 48534793040).
 */
export const ROOMS_WALK_TICKS = 1.75 * TICKS_PER_SECOND;

/** How far A walks and B sees A's copy move at least in {@link ROOMS_WALK_TICKS}, m. */
export const ROOMS_MIN_WALK_M = 5;
