/**
 * The scripted two-Player run in the co-op yard (M20 §13.1, §15.1): Player 1 waits alone for 60
 * Ticks, Player 2 joins on device `none` (its `joinTick` is 60), both walk apart along X until the
 * Group Camera reaches its limit, then walk back toward each other and settle. The recording's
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

/** True once the Group Camera's Tick framing reached its limit. */
function atLimit(view: ScriptView): boolean {
  return view.game.world.resource("groupFraming").atLimit;
}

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
      note: "walk apart until the Group Camera reaches its limit",
      move: WEST,
      movePlayer2: EAST,
      until: atLimit,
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
