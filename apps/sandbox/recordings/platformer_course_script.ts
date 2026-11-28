/**
 * The scripted run through the platformer course (M02 contract §11.2): a coyote jump, a buffered
 * jump, a tapped jump, the slopes and steps, a jump off the sliding platform, rides on the one-way
 * lift and the circling platform, landings on the one-way caps from below, a drop-through, wall
 * jumps, and the goal. The toy bin stays untouched.
 *
 * @module
 */

import { COURSE } from "../src/levels/platformer_course.ts";
import { type InputScript, type ScriptView, standingOn, walkToX } from "./run_input_script.ts";

const RIGHT = { x: 1, y: 0 };
const LEFT = { x: -1, y: 0 };
const DOWN = { x: 0, y: -1 };

const x = (view: ScriptView) => view.player.transform.position.x;
const feetY = (view: ScriptView) => view.player.transform.position.y - 0.5;
const grounded = (view: ScriptView) => view.player.characterState.grounded;
const stoppedAt = (target: number) => (view: ScriptView) =>
  Math.abs(x(view) - target) < 0.1 && Math.abs(view.player.characterState.velocity.x) < 0.3;
/** Platform progress along its path (0 .. points.length - 1, loop: 0 .. points.length). */
const progress = (view: ScriptView, name: string) => view.entity(name).platformPath!.progress;
/** True while falling with the feet less than `height` meters above the ground (y = 0). */
const aboutToLand = (height: number) => (view: ScriptView) =>
  view.player.characterState.velocity.y < 0 && feetY(view) < height && !grounded(view);

const c = COURSE;
const shaftMiddle = (c.wallLeftInner + c.wallRightInner) / 2;

/** The platformer course script. */
export const platformerCourseScript: InputScript = {
  level: "platformerCourse",
  file: "platformer-course",
  note:
    "Scripted run through the platformer course (apps/sandbox/recordings/platformer_course_script.ts).",
  steps: [
    // Gaps: coyote, buffered and tapped jumps.
    { note: "run right", move: RIGHT, until: (v) => x(v) > 3 },
    { note: "tapped hop", move: RIGHT, jump: 1, until: grounded },
    {
      note: "run right until the feet leave the start ground",
      move: RIGHT,
      until: (v) => !grounded(v),
    },
    { note: "keep running 3 Ticks in the air", move: RIGHT, ticks: 3 },
    { note: "coyote jump over the 2 m gap", move: RIGHT, jump: 30, until: aboutToLand(0.5) },
    {
      note: "press jump just before landing (buffered)",
      move: RIGHT,
      jump: 30,
      until: (v) => v.player.characterState.jumping,
    },
    {
      note: "ride the buffered jump to the ground",
      move: RIGHT,
      until: (v) => grounded(v) && x(v) > c.gap1To + 1,
    },
    { note: "run to the 3.5 m gap", move: RIGHT, until: (v) => x(v) > c.gap2From - 0.7 },
    {
      note: "jump across the 3.5 m gap",
      move: RIGHT,
      jump: 30,
      until: (v) => grounded(v) && x(v) > c.gap2To,
    },
    // Slopes.
    {
      note: "walk up the 30° and 45° ramps to the high plateau",
      move: RIGHT,
      until: (v) => feetY(v) > 2.9 && x(v) > c.plateauHighEnd - 1.5,
    },
    {
      note: "run off the high plateau and land 3 m lower",
      move: RIGHT,
      until: (v) => grounded(v) && feetY(v) < 0.1,
    },
    { note: "push into the 50° ramp: it does not climb", move: RIGHT, ticks: 60 },
    {
      note: "back up for a run-up",
      move: walkToX(c.ramp50Foot - 2.4),
      until: stoppedAt(c.ramp50Foot - 2.4),
    },
    { note: "run at the 50° ramp", move: RIGHT, until: (v) => x(v) >= c.ramp50Foot - 2.0 },
    {
      note: "jump onto the ledge above the 50° ramp",
      move: RIGHT,
      jump: 20,
      until: standingOn("ledge50"),
    },
    {
      note: "walk off the ledge",
      move: RIGHT,
      until: (v) => grounded(v) && x(v) > c.ledgeEnd + 0.5,
    },
    // Steps.
    {
      note: "walk up the 0.3 m stair; the 0.45 m step blocks",
      move: RIGHT,
      until: standingOn("step4"),
      ticks: 120,
    },
    { note: "push into the 0.45 m step", move: RIGHT, ticks: 30 },
    { note: "jump onto the 0.45 m step", move: RIGHT, jump: 10, until: standingOn("highStep") },
    {
      note: "walk off the high step",
      move: RIGHT,
      until: (v) => grounded(v) && x(v) > c.highStepTo + 0.5,
    },
    // Sliding platform.
    {
      note: "stop at the pit",
      move: walkToX(c.pit1From - 0.5),
      until: stoppedAt(c.pit1From - 0.5),
    },
    {
      note: "wait for the slider at the near end",
      until: (v) => progress(v, "slider") === 0,
      ticks: 900,
    },
    {
      note: "step onto the slider",
      move: RIGHT,
      until: (v) =>
        standingOn("slider")(v) && x(v) > v.entity("slider").transform!.position.x - 0.6,
    },
    {
      note: "ride the slider",
      until: (v) =>
        progress(v, "slider") > 0.55 && v.entity("slider").platformPath!.direction === 1,
      ticks: 900,
    },
    {
      note: "jump off the moving slider",
      move: RIGHT,
      jump: 30,
      until: (v) => grounded(v) && x(v) > c.pit1To,
    },
    // One-way lift.
    {
      note: "stop under the shaft wall",
      move: walkToX(c.shaftFrom - 0.6),
      until: stoppedAt(c.shaftFrom - 0.6),
    },
    { note: "wait until the lift is down", until: (v) => progress(v, "lift") === 0, ticks: 900 },
    {
      note: "step onto the lift",
      move: walkToX(c.liftX),
      until: (v) => standingOn("lift")(v) && stoppedAt(c.liftX)(v),
      ticks: 300,
    },
    {
      note: "ride the lift to the top",
      move: walkToX(c.liftX),
      until: (v) => progress(v, "lift") === 1,
      ticks: 900,
    },
    {
      note: "walk onto the exit ledge",
      move: walkToX(c.exitTo - 0.4),
      until: stoppedAt(c.exitTo - 0.4),
    },
    // Circling platform.
    {
      note: "wait for the circling platform beside the ledge",
      until: (v) => progress(v, "circler") > 3.35 && progress(v, "circler") < 3.5,
      ticks: 900,
    },
    { note: "hop onto the circling platform", move: RIGHT, jump: 1, until: standingOn("circler") },
    {
      note: "ride once around the bottom",
      move: (v) => walkToX(v.entity("circler").transform!.position.x)(v),
      until: (v) => progress(v, "circler") < 0.4,
      ticks: 900,
    },
    {
      note: "jump off the rising platform onto the landing",
      move: RIGHT,
      jump: 30,
      until: (v) => grounded(v) && x(v) > c.landingFrom + 0.3,
    },
    // One-way caps.
    {
      note: "walk off the landing to below the caps",
      move: walkToX(c.capX),
      until: (v) => grounded(v) && stoppedAt(c.capX)(v) && feetY(v) < 0.1,
    },
    {
      note: "jump up through the low cap",
      move: walkToX(c.capX),
      jump: 30,
      until: standingOn("capLow"),
    },
    {
      note: "jump up through the middle cap",
      move: walkToX(c.capX),
      jump: 30,
      until: standingOn("capMid"),
    },
    {
      note: "jump up through the high cap",
      move: walkToX(c.capX),
      jump: 30,
      until: standingOn("capHigh"),
    },
    { note: "settle on the high cap", move: walkToX(c.capX), ticks: 10 },
    {
      note: "drop through the high cap (down + jump)",
      move: DOWN,
      jump: 1,
      until: standingOn("capMid"),
    },
    { note: "walk off the middle cap", move: RIGHT, until: (v) => grounded(v) && feetY(v) < 0.1 },
    // Wall-jump shaft.
    {
      note: "walk into the wall-jump shaft",
      move: walkToX(shaftMiddle),
      until: stoppedAt(shaftMiddle),
    },
    {
      note: "jump and slide down the right wall",
      move: RIGHT,
      jump: 20,
      until: (v) => v.player.characterState.mode === "wallSlide",
    },
    {
      note: "wall jump off the right wall",
      move: LEFT,
      jump: 12,
      until: (v) =>
        v.player.characterState.mode === "wallSlide" && v.player.characterState.wallSide === -1,
    },
    { note: "wall jump off the left wall", move: RIGHT, jump: 12, ticks: 12 },
    { note: "fall back down", until: (v) => grounded(v) },
    {
      note: "walk to the goal",
      move: walkToX(c.goalX),
      until: (v) => v.game.world.resource("sandboxProgress").goalReached && stoppedAt(c.goalX)(v),
    },
  ],
};
