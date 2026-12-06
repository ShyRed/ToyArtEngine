/**
 * The scripted two-Player run in the co-op yard (M20 §13.1, §15.1): Player 1 waits alone for 60
 * Ticks, Player 2 joins on device `none` (its `joinTick` is 60), both keep walking apart along X
 * for {@link COOP_YARD_APART_TICKS} Ticks, well past the Group Camera's limit, so the `push`
 * Keep-in-Frame Rule stops both at the limit frame's edge (nobody is respawned: replay_test.ts
 * checks it Tick by Tick), then they walk back toward each other and settle. The recording's
 * `expect` holds both end positions (`slot:0` and `slot:1`).
 *
 * The yard's camera has yaw 0, so a `move` of (x, y) walks along +X and -Z.
 *
 * @module
 */

import { COOP_YARD_LEVEL } from "../src/levels/coop_yard.ts";
import type { InputScript, ScriptView } from "./run_input_script.ts";

const EAST = { x: 1, y: 0 };
const WEST = { x: -1, y: 0 };
const STILL = { x: 0, y: 0 };

/** The Tick Player 2 joins at (its first latch). */
export const COOP_YARD_JOIN_TICK = 60;

/**
 * Ticks both Players hold the stick away from each other: long enough to reach the limit and then
 * push against it for seconds.
 */
export const COOP_YARD_APART_TICKS = 360;
/** The Tick the walk apart starts at (after the wait and 20 Ticks of standing together). */
export const COOP_YARD_APART_FROM_TICK = COOP_YARD_JOIN_TICK + 20;

/** Ground distance between the two Players. */
function apart(view: ScriptView): number {
  const a = view.player.transform.position;
  const b = view.player2.transform.position;
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** The co-op yard script. */
export const coopYardScript: InputScript = {
  level: COOP_YARD_LEVEL,
  file: "coop-yard",
  note: "Two Players walk apart to the Group Camera's limit and back " +
    "(apps/sandbox/recordings/coop_yard_script.ts).",
  expectEntities: ["slot:0", "slot:1"],
  steps: [
    { note: "Player 1 waits alone", move: STILL, ticks: COOP_YARD_JOIN_TICK },
    { note: "Player 2 joins and both stand", joinPlayer2: true, move: STILL, ticks: 20 },
    {
      note: "walk apart past the Group Camera's limit: push stops both at the frame's edge",
      move: WEST,
      movePlayer2: EAST,
      ticks: COOP_YARD_APART_TICKS,
    },
    {
      note: "walk back toward each other",
      move: EAST,
      movePlayer2: WEST,
      until: (view) => apart(view) < 3,
    },
    { note: "stand and settle", move: STILL, movePlayer2: STILL, ticks: 40 },
  ],
};
