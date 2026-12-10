/**
 * The Tick counts of `rooms.e2e.ts` step 1 (M24 §6.4): the settle before A's walk and the walk
 * itself, as Ticks of the client simulation (`TICKS_PER_SECOND`, 60 Hz), chosen to simulate what
 * the old wall-clock waits did (a 1.5 s settle, a 2 s hold). Not a test file.
 *
 * @module
 */

import { TICKS_PER_SECOND } from "./simulation_waits.ts";

/** Ticks both pages settle for before the walk: 1.5 s of simulation each. */
export const ROOMS_SETTLE_TICKS = 1.5 * TICKS_PER_SECOND;

/** Ticks of A the walk right is held for: 2 s of simulation. */
export const ROOMS_WALK_TICKS = 2 * TICKS_PER_SECOND;

/** How far A walks and B sees A's copy move at least, m. */
export const ROOMS_MIN_WALK_M = 5;
