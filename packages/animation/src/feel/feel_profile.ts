/**
 * The Animation Feel Profile as the feel curves read it (M03 contract §10.1): the `animation`
 * section of the resolved style, with the lean spring resolved to numbers.
 *
 * `animation.feel` refreshes one profile per World every Tick from the Style Vector (so blends,
 * transitions and the "reduceMotion" layer reach the curves without reading `style.preset`, which
 * allocates), allocation-free. Games without the style Plugin use the Diorama values.
 *
 * @module
 */

import type { SpringParams } from "@toyart/core";
import { type AnimationFeel, dioramaPreset, styleChannel } from "@toyart/style";
import { ownShape } from "./feel_scratch.ts";

/**
 * The feel numbers of one Tick. Same shape as `AnimationFeel`, except the lean spring is numbers and
 * `steppingFps` is left out (the animator reads it, M04 §13.7).
 */
export interface FeelProfile extends Omit<AnimationFeel, "lean" | "steppingFps"> {
  /** `lean.spring` resolved to parameters (a blend mixes the named springs by their weights). */
  lean: { runDeg: number; skidDeg: number; spring: SpringParams };
}

/** A new profile holding `feel` (Diorama's when omitted). Not a hot path. */
export function createFeelProfile(
  feel: Readonly<AnimationFeel> = dioramaPreset.animation,
): FeelProfile {
  const springs = feel.springs;
  const idle = feel.idle;
  const squash = feel.squash;
  // Every object gets its own hidden class (ownShape), so readFeelProfile's per-Tick writes of
  // fractions never allocate; ranges are fresh number arrays for the same reason.
  return ownShape<FeelProfile>({
    exaggeration: feel.exaggeration,
    squashClamp: [feel.squashClamp[0], feel.squashClamp[1]],
    motionScale: feel.motionScale,
    springs: ownShape({
      bouncy: ownShape({ ...springs.bouncy }),
      snappy: ownShape({ ...springs.snappy }),
      soft: ownShape({ ...springs.soft }),
    }),
    idle: ownShape({
      ...idle,
      breathPeriodS: [idle.breathPeriodS[0], idle.breathPeriodS[1]],
      swayDeg: [idle.swayDeg[0], idle.swayDeg[1]],
      swayPeriodS: [idle.swayPeriodS[0], idle.swayPeriodS[1]],
      bobM: [idle.bobM[0], idle.bobM[1]],
      bobPeriodS: [idle.bobPeriodS[0], idle.bobPeriodS[1]],
    }),
    squash: ownShape({
      land: ownShape({ ...squash.land }),
      jump: ownShape({ ...squash.jump }),
      airborne: ownShape({ ...squash.airborne }),
      anticipate: ownShape({ ...squash.anticipate }),
      impact: ownShape({ ...squash.impact }),
      pickup: ownShape({ ...squash.pickup }),
    }),
    lean: ownShape({
      runDeg: feel.lean.runDeg,
      skidDeg: feel.lean.skidDeg,
      spring: ownShape({ ...springs[feel.lean.spring] }),
    }),
    locomotion: ownShape({ ...feel.locomotion }),
    cutout: ownShape({ ...feel.cutout }),
  });
}

/** Offset of a Style Vector channel (resolved once at module load). */
const at = (path: string): number => styleChannel(`animation.${path}`);

/** Offsets of every `animation.*` channel the profile reads. */
const OFFSET = {
  exaggeration: at("exaggeration"),
  clampMin: at("squashClamp.0"),
  clampMax: at("squashClamp.1"),
  motionScale: at("motionScale"),
  bouncy: at("springs.bouncy.stiffness"),
  snappy: at("springs.snappy.stiffness"),
  soft: at("springs.soft.stiffness"),
  idle: at("idle.breathScale"),
  land: at("squash.land.amount"),
  jump: at("squash.jump.stretch"),
  airborne: at("squash.airborne.rise"),
  anticipate: at("squash.anticipate.amount"),
  impact: at("squash.impact.amount"),
  pickup: at("squash.pickup.scale"),
  runDeg: at("lean.runDeg"),
  skidDeg: at("lean.skidDeg"),
  leanBouncy: at("lean.spring=bouncy"),
  leanSnappy: at("lean.spring=snappy"),
  leanSoft: at("lean.spring=soft"),
  locomotion: at("locomotion.hopHeight"),
  cutout: at("cutout.wobbleDeg"),
};

/** The schema walk lays a section's numbers out in declaration order; this checks the runs we rely on. */
function assertRun(base: number, section: string, names: readonly string[]): void {
  for (let i = 0; i < names.length; i++) {
    if (at(`${section}.${names[i]}`) !== base + i) {
      throw new Error(`feel_profile: animation.${section}.${names[i]} moved in STYLE_LAYOUT`);
    }
  }
}
assertRun(OFFSET.bouncy, "springs.bouncy", ["stiffness", "damping", "mass"]);
assertRun(OFFSET.snappy, "springs.snappy", ["stiffness", "damping", "mass"]);
assertRun(OFFSET.soft, "springs.soft", ["stiffness", "damping", "mass"]);
assertRun(OFFSET.idle, "idle", [
  "breathScale",
  "breathPeriodS.0",
  "breathPeriodS.1",
  "swayDeg.0",
  "swayDeg.1",
  "swayPeriodS.0",
  "swayPeriodS.1",
  "bobM.0",
  "bobM.1",
  "bobPeriodS.0",
  "bobPeriodS.1",
  "spinDegPerS",
  "pulseAmount",
  "pulseHz",
]);
assertRun(OFFSET.land, "squash.land", [
  "amount",
  "overshoot",
  "squashS",
  "overshootS",
  "settleS",
  "minSpeed",
  "fullSpeed",
]);
assertRun(OFFSET.jump, "squash.jump", ["stretch", "relax", "relaxS", "settleS"]);
assertRun(OFFSET.airborne, "squash.airborne", ["rise", "fall"]);
assertRun(OFFSET.anticipate, "squash.anticipate", ["amount", "durationS", "leanDeg"]);
assertRun(OFFSET.impact, "squash.impact", ["amount", "squashS", "jitters", "jitterS"]);
assertRun(OFFSET.pickup, "squash.pickup", ["scale", "upS", "shrinkS"]);
assertRun(OFFSET.locomotion, "locomotion", [
  "hopHeight",
  "stepHz",
  "fullSpeed",
  "waddleDeg",
  "rollDegPerMeter",
]);
assertRun(OFFSET.cutout, "cutout", [
  "wobbleDeg",
  "wobblePeriodS",
  "popS",
  "flipS",
  "foldS",
  "flutterHz",
  "flutterDeg",
]);

/** Copy three consecutive spring numbers from the vector. */
function readSpring(out: SpringParams, v: Readonly<Float64Array>, o: number): void {
  out.stiffness = v[o];
  out.damping = v[o + 1];
  out.mass = v[o + 2];
}

/**
 * Refresh `out` from the Style Vector (`style.vector`), allocation-free. The lean spring is the
 * weighted mix of the named springs by the `lean.spring=*` weights (one weight is 1 for a plain
 * preset; a blend mixes them).
 */
export function readFeelProfile(out: FeelProfile, v: Readonly<Float64Array>): void {
  out.exaggeration = v[OFFSET.exaggeration];
  out.squashClamp[0] = v[OFFSET.clampMin];
  out.squashClamp[1] = v[OFFSET.clampMax];
  out.motionScale = v[OFFSET.motionScale];
  const springs = out.springs;
  readSpring(springs.bouncy, v, OFFSET.bouncy);
  readSpring(springs.snappy, v, OFFSET.snappy);
  readSpring(springs.soft, v, OFFSET.soft);

  const idle = out.idle;
  let o = OFFSET.idle;
  idle.breathScale = v[o];
  idle.breathPeriodS[0] = v[o + 1];
  idle.breathPeriodS[1] = v[o + 2];
  idle.swayDeg[0] = v[o + 3];
  idle.swayDeg[1] = v[o + 4];
  idle.swayPeriodS[0] = v[o + 5];
  idle.swayPeriodS[1] = v[o + 6];
  idle.bobM[0] = v[o + 7];
  idle.bobM[1] = v[o + 8];
  idle.bobPeriodS[0] = v[o + 9];
  idle.bobPeriodS[1] = v[o + 10];
  idle.spinDegPerS = v[o + 11];
  idle.pulseAmount = v[o + 12];
  idle.pulseHz = v[o + 13];

  const squash = out.squash;
  o = OFFSET.land;
  squash.land.amount = v[o];
  squash.land.overshoot = v[o + 1];
  squash.land.squashS = v[o + 2];
  squash.land.overshootS = v[o + 3];
  squash.land.settleS = v[o + 4];
  squash.land.minSpeed = v[o + 5];
  squash.land.fullSpeed = v[o + 6];
  o = OFFSET.jump;
  squash.jump.stretch = v[o];
  squash.jump.relax = v[o + 1];
  squash.jump.relaxS = v[o + 2];
  squash.jump.settleS = v[o + 3];
  squash.airborne.rise = v[OFFSET.airborne];
  squash.airborne.fall = v[OFFSET.airborne + 1];
  o = OFFSET.anticipate;
  squash.anticipate.amount = v[o];
  squash.anticipate.durationS = v[o + 1];
  squash.anticipate.leanDeg = v[o + 2];
  o = OFFSET.impact;
  squash.impact.amount = v[o];
  squash.impact.squashS = v[o + 1];
  squash.impact.jitters = v[o + 2];
  squash.impact.jitterS = v[o + 3];
  o = OFFSET.pickup;
  squash.pickup.scale = v[o];
  squash.pickup.upS = v[o + 1];
  squash.pickup.shrinkS = v[o + 2];

  readLean(out, v);

  const locomotion = out.locomotion;
  o = OFFSET.locomotion;
  locomotion.hopHeight = v[o];
  locomotion.stepHz = v[o + 1];
  locomotion.fullSpeed = v[o + 2];
  locomotion.waddleDeg = v[o + 3];
  locomotion.rollDegPerMeter = v[o + 4];

  const cutout = out.cutout;
  o = OFFSET.cutout;
  cutout.wobbleDeg = v[o];
  cutout.wobblePeriodS = v[o + 1];
  cutout.popS = v[o + 2];
  cutout.flipS = v[o + 3];
  cutout.foldS = v[o + 4];
  cutout.flutterHz = v[o + 5];
  cutout.flutterDeg = v[o + 6];
}

/** Lean angles and the weighted lean spring. */
function readLean(out: FeelProfile, v: Readonly<Float64Array>): void {
  const lean = out.lean;
  lean.runDeg = v[OFFSET.runDeg];
  lean.skidDeg = v[OFFSET.skidDeg];
  const wb = v[OFFSET.leanBouncy];
  const wn = v[OFFSET.leanSnappy];
  const ws = v[OFFSET.leanSoft];
  const total = wb + wn + ws;
  const springs = out.springs;
  const spring = lean.spring;
  if (!(total > 0)) {
    spring.stiffness = springs.snappy.stiffness;
    spring.damping = springs.snappy.damping;
    spring.mass = springs.snappy.mass;
    return;
  }
  spring.stiffness = (wb * springs.bouncy.stiffness + wn * springs.snappy.stiffness +
    ws * springs.soft.stiffness) / total;
  spring.damping = (wb * springs.bouncy.damping + wn * springs.snappy.damping +
    ws * springs.soft.damping) / total;
  spring.mass = (wb * springs.bouncy.mass + wn * springs.snappy.mass + ws * springs.soft.mass) /
    total;
}
