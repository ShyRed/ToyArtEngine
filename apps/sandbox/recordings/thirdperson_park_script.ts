/**
 * The scripted run through the third-person park (M02 contract §11.2): camera look input first (so
 * every later move is camera-relative at a turned yaw), a double jump onto the spinning disc, a
 * ride on it, up the 45° slide onto the tower and down again, and the goal. The pendulum, the
 * seesaw and the revolving door stay untouched.
 *
 * @module
 */

import { PARK } from "../src/levels/thirdperson_park.ts";
import {
  arrivedAt,
  type InputScript,
  type ScriptView,
  standingOn,
  walkTo,
} from "./run_input_script.ts";

const feetY = (view: ScriptView) => view.player.transform.position.y - 0.5;
const z = (view: ScriptView) => view.player.transform.position.z;
const grounded = (view: ScriptView) => view.player.characterState.grounded;
const falling = (view: ScriptView) => view.player.characterState.velocity.y < 0;

const p = PARK;
const discApproach = { x: p.disc.x, z: p.disc.z + p.discRadius + 1.2 };

/** The third-person park script. */
export const thirdpersonParkScript: InputScript = {
  level: "thirdpersonPark",
  file: "thirdperson-park",
  note:
    "Scripted run through the third-person park (apps/sandbox/recordings/thirdperson_park_script.ts).",
  steps: [
    {
      note: "look around: turn the camera 90° left and tilt it down",
      look: { x: -20, y: 5 },
      ticks: 30,
    },
    { note: "walk past the seesaw", move: walkTo(11, 4), until: arrivedAt(11, 4, 0.5) },
    {
      note: "walk up to the spinning disc",
      move: walkTo(discApproach.x, discApproach.z),
      until: arrivedAt(discApproach.x, discApproach.z),
    },
    {
      note: "jump toward the disc",
      move: walkTo(p.disc.x, p.disc.z + 1),
      jump: 20,
      until: falling,
    },
    {
      note: "double jump onto the disc, 1 m from its center",
      move: walkTo(p.disc.x, p.disc.z + 1),
      jump: 20,
      until: standingOn("disc"),
    },
    { note: "ride the spinning disc", ticks: 150 },
    {
      note: "jump off the disc",
      move: walkTo(p.tower.x, p.slideFootZ + 1),
      jump: 20,
      until: (v) => grounded(v) && !standingOn("disc")(v),
    },
    {
      note: "walk to the foot of the slide",
      move: walkTo(p.tower.x, p.slideFootZ + 1),
      until: arrivedAt(p.tower.x, p.slideFootZ + 1, 0.3),
    },
    {
      note: "walk up the 45° slide onto the tower",
      move: walkTo(p.tower.x, p.tower.z),
      until: (v) => standingOn("tower")(v) && arrivedAt(p.tower.x, p.tower.z, 0.3)(v),
    },
    {
      note: "walk back down the slide",
      move: walkTo(p.tower.x, p.slideFootZ + 3),
      until: (v) => feetY(v) < 0.05 && z(v) > p.slideFootZ + 0.5,
    },
    {
      note: "walk to the goal",
      move: walkTo(p.goal.x, p.goal.z),
      until: (v) =>
        v.game.world.resource("sandboxProgress").goalReached &&
        arrivedAt(p.goal.x, p.goal.z, 0.3)(v),
    },
  ],
};
