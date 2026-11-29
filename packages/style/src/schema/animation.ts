/**
 * Schema of the `animation` section, the Animation Feel Profile (STY-01, STY-10; M03 §10.1).
 *
 * @module
 */

import { field, type Fields } from "@toyart/core";
import { ratio, seconds, spring } from "./field_helpers.ts";

/** A scale factor 0..3 (1 = unchanged). */
function factor(doc: string) {
  return field.number({ min: 0, max: 3, unit: "ratio", doc });
}

/** A speed in m/s, 0..50. */
function speed(doc: string) {
  return field.number({ min: 0, max: 50, unit: "m/s", doc });
}

/** An angle in degrees, 0..max. */
function degrees(doc: string, max = 90) {
  return field.number({ min: 0, max, unit: "deg", doc });
}

const squashFields = {
  land: field.object({
    amount: factor("Landing squash scale."),
    overshoot: factor("Landing overshoot scale."),
    squashS: seconds("Squash time."),
    overshootS: seconds("Overshoot time."),
    settleS: seconds("Settle time."),
    minSpeed: speed("Landing speed with no squash."),
    fullSpeed: speed("Landing speed with full squash."),
  }, { doc: "Landing squash." }),
  jump: field.object({
    stretch: factor("Takeoff stretch scale."),
    relax: factor("Relaxed stretch scale."),
    relaxS: seconds("Relax time."),
    settleS: seconds("Settle time."),
  }, { doc: "Takeoff stretch." }),
  airborne: field.object({
    rise: factor("Stretch while moving up."),
    fall: factor("Stretch while moving down."),
  }, { doc: "Velocity-driven airborne stretch." }),
  anticipate: field.object({
    amount: factor("Anticipation squash scale."),
    durationS: seconds("Anticipation time."),
    leanDeg: degrees("Backward lean."),
  }, { doc: "Jump anticipation." }),
  impact: field.object({
    amount: factor("Impact squash scale."),
    squashS: seconds("Squash time."),
    jitters: field.number({ min: 0, max: 20, doc: "Jitter count." }),
    jitterS: seconds("Jitter time."),
  }, { doc: "Hit / hurt impact." }),
  pickup: field.object({
    scale: factor("Pickup pop scale."),
    upS: seconds("Pop-up time."),
    shrinkS: seconds("Shrink time."),
  }, { doc: "Collectible pickup." }),
} satisfies Fields;

const cutoutFields = {
  wobbleDeg: degrees("Idle wobble amplitude."),
  wobblePeriodS: seconds("Idle wobble period.", 60),
  popS: seconds("Pop-in / pop-out time."),
  flipS: seconds("Flip time."),
  foldS: seconds("Fold time."),
  flutterHz: field.number({ min: 0, max: 60, unit: "1/s", doc: "Flutter frequency." }),
  flutterDeg: degrees("Flutter amplitude."),
} satisfies Fields;

/** Fields of AnimationFeel. */
export const animationFields = {
  exaggeration: ratio("Exaggeration multiplier (Diorama 0.6, Storybook 1.0).", 2),
  squashClamp: field.range({
    default: [1, 1],
    min: 0.1,
    max: 3,
    unit: "ratio",
    doc: "Squash & stretch scale clamp.",
  }),
  springs: field.object({
    bouncy: spring("Squash recovery, wobble."),
    snappy: spring("UI, quick settles."),
    soft: spring("Camera follow, floaty objects."),
  }, { doc: "Named springs." }),
  idle: field.object({
    breathScale: ratio("Breathing scale amplitude.", 0.5),
    breathPeriodS: field.range({ min: 0, max: 60, unit: "s", doc: "Breathing period range." }),
    swayDeg: field.range({ min: 0, max: 90, unit: "deg", doc: "Sway amplitude range." }),
    swayPeriodS: field.range({ min: 0, max: 60, unit: "s", doc: "Sway period range." }),
    bobM: field.range({ min: 0, max: 2, unit: "m", doc: "Bob amplitude range." }),
    bobPeriodS: field.range({ min: 0, max: 60, unit: "s", doc: "Bob period range." }),
    spinDegPerS: field.number({
      min: 0,
      max: 3600,
      unit: "deg/s",
      doc: "Linear collectible spin.",
    }),
    pulseAmount: ratio("Hazard scale pulse amplitude.", 0.5),
    pulseHz: field.number({ min: 0, max: 20, unit: "1/s", doc: "Hazard pulse frequency." }),
  }, { doc: "Idle life." }),
  motionScale: ratio("Accessibility multiplier on every feel amount.", 2),
  squash: field.object(squashFields, { doc: "Squash and stretch amounts at exaggeration 1." }),
  lean: field.object({
    runDeg: degrees("Lean into a run at full speed."),
    skidDeg: degrees("Lean back on a skid."),
    spring: field.enum(["bouncy", "snappy", "soft"], { doc: "Named spring of the lean." }),
  }, { doc: "Lean into movement." }),
  locomotion: field.object({
    hopHeight: field.number({ min: 0, max: 2, unit: "m", doc: "Hop-walk height." }),
    stepHz: field.number({ min: 0, max: 30, unit: "1/s", doc: "Steps per second at fullSpeed." }),
    fullSpeed: field.number({
      min: 0,
      max: 100,
      unit: "m/s",
      doc: "Speed where steps reach stepHz.",
    }),
    waddleDeg: degrees("Waddle roll amplitude."),
    rollDegPerMeter: field.number({
      min: 0,
      max: 3600,
      doc: "Roll rate per meter; 0 = from radius.",
    }),
  }, { doc: "Procedural toy locomotion." }),
  cutout: field.object(cutoutFields, { doc: "Paper Cutout motion." }),
  steppingFps: field.integer({
    default: 0,
    min: 0,
    max: 30,
    doc: "Stop-motion rate for animated Entities; 0 = smooth (ANI-08).",
  }),
} satisfies Fields;
