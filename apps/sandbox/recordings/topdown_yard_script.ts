/**
 * The scripted run through the top-down yard (M02 contract §11.2): two dashes (one per dash lane),
 * a slide along the L-wall, up the 15° ramp onto the deck, down the 30° ramp, and the goal. The
 * crates and the gate stay untouched.
 *
 * The yard's camera has yaw 0, so a `move` of (x, y) walks along +X and -Z.
 *
 * @module
 */

import { YARD } from "../src/levels/topdown_yard.ts";
import { arrivedAt, type InputScript, type ScriptView, walkTo } from "./run_input_script.ts";

const EAST = { x: 1, y: 0 };
const WEST = { x: -1, y: 0 };
/** Diagonally into the L-wall's long arm (north) while sliding west. */
const NORTH_WEST = { x: -Math.SQRT1_2, y: Math.SQRT1_2 };

const x = (view: ScriptView) => view.player.transform.position.x;
const z = (view: ScriptView) => view.player.transform.position.z;
const feetY = (view: ScriptView) => view.player.transform.position.y - 0.5;
const dashing = (view: ScriptView) => view.player.characterState.mode === "dash";

const y = YARD;

/** The top-down yard script. */
export const topdownYardScript: InputScript = {
  level: "topdownYard",
  file: "topdown-yard",
  note: "Scripted run through the top-down yard (apps/sandbox/recordings/topdown_yard_script.ts).",
  steps: [
    {
      note: "walk to the west end of lane B",
      move: walkTo(y.laneFromX - 1.5, y.laneBZ),
      until: arrivedAt(y.laneFromX - 1.5, y.laneBZ),
    },
    { note: "walk east into lane B", move: EAST, until: (v) => x(v) > y.laneFromX + 1 },
    {
      note: "dash east along lane B",
      move: EAST,
      dash: true,
      until: (v) => !dashing(v),
      ticks: 30,
    },
    { note: "walk out of lane B", move: EAST, until: (v) => x(v) > y.laneToX + 0.6 },
    {
      note: "walk around to the east end of lane A",
      move: walkTo(y.laneToX + 1.5, y.laneAZ),
      until: arrivedAt(y.laneToX + 1.5, y.laneAZ, 0.3),
    },
    { note: "walk west into lane A", move: WEST, until: (v) => x(v) < y.laneToX - 1 },
    {
      note: "dash west along lane A",
      move: WEST,
      dash: true,
      until: (v) => !dashing(v),
      ticks: 30,
    },
    { note: "walk out of lane A", move: WEST, until: (v) => x(v) < y.laneFromX - 0.6 },
    {
      note: "walk to the L-wall",
      move: walkTo(y.lWallToX - 0.5, y.lWallZ + 2),
      until: arrivedAt(y.lWallToX - 0.5, y.lWallZ + 2, 0.3),
    },
    {
      note: "slide west along the L-wall, pushing into it",
      move: NORTH_WEST,
      until: (v) => x(v) < y.lWallFromX + 1,
    },
    {
      note: "walk to the foot of the 15° ramp",
      move: walkTo(y.deckToX + 4.5, y.ramp15Z),
      until: arrivedAt(y.deckToX + 4.5, y.ramp15Z, 0.3),
    },
    {
      note: "walk up the 15° ramp onto the deck",
      move: walkTo(y.deckToX - 3, 9),
      until: arrivedAt(y.deckToX - 3, 9, 0.3),
    },
    {
      note: "walk down the 30° ramp",
      move: walkTo(y.deckToX + 4, y.ramp30Z),
      until: (v) => x(v) > y.deckToX + 3 && feetY(v) < 0.05,
    },
    {
      note: "walk to the goal",
      move: walkTo(y.goal.x, y.goal.z),
      until: (v) =>
        v.game.world.resource("sandboxProgress").goalReached &&
        arrivedAt(y.goal.x, y.goal.z, 0.3)(v),
    },
  ],
};

/** True on Ticks the Player slides along the L-wall's long arm (pressed against it, moving west). */
export function slidingAlongLWall(view: Pick<ScriptView, "player">): boolean {
  const face = y.lWallZ + y.lWallThickness / 2 + 0.3; // wall face plus the capsule radius
  return Math.abs(z(view as ScriptView) - face) < 0.03 &&
    view.player.characterState.velocity.x < -1;
}
