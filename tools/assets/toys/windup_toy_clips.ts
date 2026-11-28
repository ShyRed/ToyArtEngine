/**
 * Clips of the wind-up toy rig (M04 §11.6): `idle` 2 s, `walk` 1 s, `run` 0.6 s, `jump-air`
 * 0.6 s, `fall` 0.8 s, `land` 0.3 s, plus the demo Player's `jump-start`, `hurt`, `victory` and
 * `fidget-1`. The key spins in every loop; nothing bakes squash and stretch (the engine adds it).
 * Feet plant at phase 0.25 (left) and 0.75 (right) of `walk` and `run`, where the Animation
 * Graphs put their `footstep` events.
 *
 * @module
 */

import {
  type BonePose,
  bump,
  type ClipPose,
  type ClipSpec,
  IDENTITY_QUAT,
  loopPhase,
  quatAxisAngle,
  quatMultiply,
  wave,
} from "./toy_clips.ts";

/** Key turn about its shaft (the Z axis), `turns` full turns over u in [0, 1]. */
function keyTurn(u: number, turns: number): BonePose {
  return { rotation: quatAxisAngle("z", -2 * Math.PI * turns * u) };
}

/** Morph weights in target order [squash, eyes-closed]; squash is never baked. */
function eyes(closed: number): readonly number[] {
  return [0, closed];
}

/** Feet in their bind pose. */
const FEET_AT_REST: Readonly<Record<string, BonePose>> = {
  "foot-l": { offset: [0, 0, 0] },
  "foot-r": { offset: [0, 0, 0] },
};

/** A stepping gait: stride (m), foot lift (m), hips bob (m), forward tilt (rad). */
function gait(phase: number, stride: number, lift: number, bob: number, tilt: number): ClipPose {
  const foot = (plantPhase: number): BonePose => ({
    offset: [
      0,
      lift * Math.max(0, -Math.sin(2 * Math.PI * (phase - plantPhase))),
      stride * Math.cos(2 * Math.PI * (phase - plantPhase)),
    ],
  });
  const sway = 0.05 * Math.sin(2 * Math.PI * (phase - 0.25));
  return {
    bones: {
      hips: {
        offset: [0, -bob * Math.cos(4 * Math.PI * (phase - 0.25)), 0],
        rotation: quatMultiply(quatAxisAngle("x", tilt), quatAxisAngle("z", sway)),
      },
      head: { rotation: quatAxisAngle("x", -0.5 * tilt + 0.03 * wave(phase, 2)) },
      key: keyTurn(phase, 1),
      "foot-l": foot(0.25),
      "foot-r": foot(0.75),
    },
  };
}

/** The six clips both wind-up toys share. */
export function windupToyClips(): ClipSpec[] {
  return [
    {
      name: "idle",
      durationS: 2,
      pose: (t) => {
        const p = loopPhase(t, 2);
        return {
          bones: {
            hips: { offset: [0, 0.012 * wave(p), 0], rotation: quatAxisAngle("z", 0.03 * wave(p)) },
            head: { rotation: quatAxisAngle("x", 0.04 * wave(p, 1, 0.25)) },
            key: keyTurn(p, 1),
            ...FEET_AT_REST,
          },
        };
      },
    },
    { name: "walk", durationS: 1, pose: (t) => gait(loopPhase(t, 1), 0.1, 0.05, 0.015, 0.04) },
    { name: "run", durationS: 0.6, pose: (t) => gait(loopPhase(t, 0.6), 0.16, 0.09, 0.03, 0.14) },
    {
      name: "jump-air",
      durationS: 0.6,
      pose: (t) => {
        const p = loopPhase(t, 0.6);
        const flutter = 0.01 * wave(p);
        return {
          bones: {
            hips: { offset: [0, 0, 0], rotation: quatAxisAngle("x", -0.08) },
            head: { rotation: quatAxisAngle("x", -0.06) },
            key: keyTurn(p, 2),
            "foot-l": { offset: [0, 0.04 + flutter, 0.03] },
            "foot-r": { offset: [0, 0.04 - flutter, 0.03] },
          },
        };
      },
    },
    {
      name: "fall",
      durationS: 0.8,
      pose: (t) => {
        const p = loopPhase(t, 0.8);
        return {
          bones: {
            hips: { offset: [0, 0, 0], rotation: quatAxisAngle("x", 0.06 * wave(p)) },
            head: { rotation: quatAxisAngle("x", 0.1) },
            key: keyTurn(p, 1),
            "foot-l": { offset: [0, -0.01, 0.04 * wave(p, 2)] },
            "foot-r": { offset: [0, -0.01, -0.04 * wave(p, 2)] },
          },
        };
      },
    },
    {
      name: "land",
      durationS: 0.3,
      pose: (t) => {
        const u = t / 0.3;
        return {
          bones: {
            hips: { offset: [0, -0.06 * bump(u), 0], rotation: IDENTITY_QUAT },
            head: { rotation: quatAxisAngle("x", 0.1 * bump(u)) },
            key: keyTurn(u, 0.25),
            ...FEET_AT_REST,
          },
          weights: eyes(0.6 * bump(u)),
        };
      },
    },
  ];
}

/** The demo Player's extra clips: `jump-start` 0.2 s, `hurt` 0.4 s, `victory` 1.2 s, `fidget-1` 2 s. */
export function windupPlayerExtraClips(): ClipSpec[] {
  return [
    {
      name: "jump-start",
      durationS: 0.2,
      pose: (t) => {
        const u = t / 0.2;
        return {
          bones: {
            hips: { offset: [0, -0.05 * u, 0], rotation: IDENTITY_QUAT },
            head: { rotation: quatAxisAngle("x", 0.08 * u) },
            key: keyTurn(u, 0.25),
            ...FEET_AT_REST,
          },
        };
      },
    },
    {
      name: "hurt",
      durationS: 0.4,
      pose: (t) => {
        const u = t / 0.4;
        return {
          bones: {
            hips: { offset: [0, 0, 0], rotation: quatAxisAngle("x", -0.15 * bump(u)) },
            head: { rotation: quatAxisAngle("y", 0.35 * Math.sin(4 * Math.PI * u) * (1 - u)) },
            key: keyTurn(u, 0.5),
            ...FEET_AT_REST,
          },
          weights: eyes(Math.min(1, 2 * bump(u))),
        };
      },
    },
    {
      name: "victory",
      durationS: 1.2,
      pose: (t) => {
        const u = t / 1.2;
        const hop = Math.abs(Math.sin(2 * Math.PI * u));
        return {
          bones: {
            hips: { offset: [0, 0.08 * hop, 0], rotation: IDENTITY_QUAT },
            head: { rotation: quatAxisAngle("z", 0.15 * Math.sin(2 * Math.PI * u)) },
            key: keyTurn(u, 3),
            "foot-l": { offset: [0, 0.04 * hop, 0] },
            "foot-r": { offset: [0, 0.04 * hop, 0] },
          },
        };
      },
    },
    {
      name: "fidget-1",
      durationS: 2,
      pose: (t) => {
        const u = t / 2;
        return {
          bones: {
            hips: { offset: [0, 0, 0], rotation: IDENTITY_QUAT },
            head: {
              rotation: quatMultiply(
                quatAxisAngle("y", 0.5 * Math.sin(2 * Math.PI * u)),
                quatAxisAngle("x", 0.05 * bump(u)),
              ),
            },
            key: keyTurn(u, 0.5),
            ...FEET_AT_REST,
          },
        };
      },
    },
  ];
}
