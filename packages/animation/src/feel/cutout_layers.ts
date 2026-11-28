/**
 * Paper Cutout feel layers (`cutoutMotion`, ANI-10, M03 contract §10.3): the idle wobble, then one
 * layer per action (only the action in `cutoutMotion.action` applies; rules in `feel_frame.ts`).
 * Pop-out, flip and fold hold their end pose; flutter runs while the action stays `flutter`.
 *
 * @module
 */

import type { ComponentTypes } from "@toyart/core";
import {
  type CutoutActionState,
  flipYawDeg,
  flutterPitchDeg,
  foldPitchDeg,
  popInPitchDeg,
  popOutPitchDeg,
  wobblePitchDeg,
} from "./cutout_curves.ts";
import type { FeelFrame, FeelLayer } from "./feel_frame.ts";
import { idlePhase } from "./idle_curve.ts";

/** Seconds since the cutout action started. */
function actionTau(cutout: ComponentTypes["cutoutMotion"], frame: FeelFrame): number {
  return (frame.tick - cutout.actionStartTick) * frame.dt;
}

/** True when the cutout runs `action` (stamped at a Tick). */
function acting(
  cutout: Readonly<ComponentTypes["cutoutMotion"]>,
  action: CutoutActionState,
): boolean {
  return cutout.action === action && cutout.actionStartTick >= 0;
}

/** Idle wobble about the bottom edge. */
export const cutoutWobbleLayer: FeelLayer<"cutoutMotion"> = {
  component: "cutoutMotion",
  applies: (cutout) => cutout.wobble,
  run(_world, entity, cutout, frame, pose) {
    const phase = idlePhase(cutout.phase, entity.id);
    pose.rx += wobblePitchDeg(frame.profile.cutout, frame.profile.motionScale, frame.t, phase);
  },
};

/** Pop-in: -90° → 0 (easeOutBack). */
export const popInLayer: FeelLayer<"cutoutMotion"> = {
  component: "cutoutMotion",
  applies: (cutout) => acting(cutout, "popIn"),
  run(_world, _entity, cutout, frame, pose) {
    pose.rx += popInPitchDeg(frame.profile.cutout, actionTau(cutout, frame));
  },
};

/** Pop-out: 0 → -90° (easeInBack), held. */
export const popOutLayer: FeelLayer<"cutoutMotion"> = {
  component: "cutoutMotion",
  applies: (cutout) => acting(cutout, "popOut"),
  run(_world, _entity, cutout, frame, pose) {
    pose.rx += popOutPitchDeg(frame.profile.cutout, actionTau(cutout, frame));
  },
};

/** Flip: yaw 0 → 180° (easeInOutSine), held. */
export const flipLayer: FeelLayer<"cutoutMotion"> = {
  component: "cutoutMotion",
  applies: (cutout) => acting(cutout, "flip"),
  run(_world, _entity, cutout, frame, pose) {
    pose.ry += flipYawDeg(frame.profile.cutout, actionTau(cutout, frame));
  },
};

/** Fold: 0 → 90° (easeInBack), stays folded. */
export const foldLayer: FeelLayer<"cutoutMotion"> = {
  component: "cutoutMotion",
  applies: (cutout) => acting(cutout, "fold"),
  run(_world, _entity, cutout, frame, pose) {
    pose.rx += foldPitchDeg(frame.profile.cutout, actionTau(cutout, frame));
  },
};

/** Flutter: flutterDeg · motionScale · sin(2π · flutterHz · tau). */
export const flutterLayer: FeelLayer<"cutoutMotion"> = {
  component: "cutoutMotion",
  applies: (cutout) => acting(cutout, "flutter"),
  run(_world, _entity, cutout, frame, pose) {
    const profile = frame.profile;
    pose.rx += flutterPitchDeg(profile.cutout, profile.motionScale, actionTau(cutout, frame));
  },
};
