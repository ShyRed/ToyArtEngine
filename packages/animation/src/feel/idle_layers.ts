/**
 * Idle feel layers (`idleMotion`, M03 contract §10.3): breath, sway, bob, collectible spin and
 * hazard pulse, one layer per flag (rules in `feel_frame.ts`).
 *
 * @module
 */

import type { FeelLayer } from "./feel_frame.ts";
import {
  bobLiftM,
  breathScaleXZ,
  breathScaleY,
  IDLE_PICK,
  idlePhase,
  pickInRange,
  pulseScale,
  spinAngleDeg,
  swayRollDeg,
} from "./idle_curve.ts";

/** Breathing: Y · (1 + b·sin), X/Z · (1 − b/2·sin). */
export const breathLayer: FeelLayer<"idleMotion"> = {
  component: "idleMotion",
  applies: (idle) => idle.breath,
  run(_world, entity, idle, frame, pose) {
    const p = frame.profile.idle;
    const motionScale = frame.profile.motionScale;
    const phase = idlePhase(idle.phase, entity.id);
    const period = pickInRange(p.breathPeriodS, phase, IDLE_PICK.breathPeriod);
    const xz = breathScaleXZ(p.breathScale, motionScale, period, frame.t, phase);
    pose.sx *= xz;
    pose.sy *= breathScaleY(p.breathScale, motionScale, period, frame.t, phase);
    pose.sz *= xz;
  },
};

/** Sway: a roll of swayDeg · sin with a period inside swayPeriodS. */
export const swayLayer: FeelLayer<"idleMotion"> = {
  component: "idleMotion",
  applies: (idle) => idle.sway,
  run(_world, entity, idle, frame, pose) {
    const p = frame.profile.idle;
    const phase = idlePhase(idle.phase, entity.id);
    const amplitude = pickInRange(p.swayDeg, phase, IDLE_PICK.swayAmplitude);
    const period = pickInRange(p.swayPeriodS, phase, IDLE_PICK.swayPeriod);
    pose.rz += swayRollDeg(amplitude, frame.profile.motionScale, period, frame.t, phase);
  },
};

/** Bob: a lift of bobM · sin with a period inside bobPeriodS. */
export const bobLayer: FeelLayer<"idleMotion"> = {
  component: "idleMotion",
  applies: (idle) => idle.bob,
  run(_world, entity, idle, frame, pose) {
    const p = frame.profile.idle;
    const phase = idlePhase(idle.phase, entity.id);
    const amplitude = pickInRange(p.bobM, phase, IDLE_PICK.bobAmplitude);
    const period = pickInRange(p.bobPeriodS, phase, IDLE_PICK.bobPeriod);
    pose.py += bobLiftM(amplitude, frame.profile.motionScale, period, frame.t, phase);
  },
};

/** Collectible spin: linear at spinDegPerS · motionScale about spinAxis (accumulated in spinDeg). */
export const spinLayer: FeelLayer<"idleMotion"> = {
  component: "idleMotion",
  applies: (idle) => idle.spin,
  run(_world, _entity, idle, frame, pose) {
    const p = frame.profile.idle;
    const angle = spinAngleDeg(idle.spinDeg, p.spinDegPerS, frame.profile.motionScale, frame.dt);
    idle.spinDeg = angle;
    const axis = idle.spinAxis;
    pose.rx += axis === "x" ? angle : 0;
    pose.ry += axis === "y" ? angle : 0;
    pose.rz += axis === "z" ? angle : 0;
  },
};

/** Hazard pulse: uniform scale 1 + pulseAmount · motionScale · sin(2π · pulseHz · t + phase), pivot center. */
export const pulseLayer: FeelLayer<"idleMotion"> = {
  component: "idleMotion",
  applies: (idle) => idle.pulse,
  run(_world, entity, idle, frame, pose) {
    const p = frame.profile.idle;
    const phase = idlePhase(idle.phase, entity.id);
    pose.scaleUniform(
      pulseScale(p.pulseAmount, frame.profile.motionScale, p.pulseHz, frame.t, phase),
    );
    pose.centerHint = true;
  },
};
