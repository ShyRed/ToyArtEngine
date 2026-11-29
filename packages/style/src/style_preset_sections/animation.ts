/**
 * Animation Feel Profile section of a Style Preset (M01 contract §4, M03 §3.1, §10.1).
 *
 * @module
 */

import type { SpringParams } from "@toyart/core";

/** A named feel spring. */
export type FeelSpringName = "bouncy" | "snappy" | "soft";

/** Motion feel (the Animation Feel Profile). */
export interface AnimationFeel {
  /** Diorama 0.6, Storybook 1.0. */
  exaggeration: number;
  /** e.g. [0.6, 1.4]. */
  squashClamp: [number, number];
  springs: { bouncy: SpringParams; snappy: SpringParams; soft: SpringParams };
  idle: {
    breathScale: number;
    breathPeriodS: [number, number];
    swayDeg: [number, number];
    swayPeriodS: [number, number];
    bobM: [number, number];
    bobPeriodS: [number, number];
    /** Linear spin of collectibles. */
    spinDegPerS: number;
    /** Uniform scale pulse of hazards. */
    pulseAmount: number;
    pulseHz: number;
  };
  /** Accessibility multiplier on every feel amount (squash, lean, bob, sway); "reduceMotion" sets 0.5. */
  motionScale: number;
  squash: SquashFeel;
  lean: { runDeg: number; skidDeg: number; spring: FeelSpringName };
  /** fullSpeed (m/s): the speed at which steps reach stepHz and lean reaches runDeg. */
  locomotion: {
    hopHeight: number;
    stepHz: number;
    fullSpeed: number;
    waddleDeg: number;
    rollDegPerMeter: number;
  };
  cutout: CutoutFeel;
  /** Stop-motion rate for animated Entities (frames per second); 0 = smooth (ANI-08, M04 §13.7). */
  steppingFps: number;
}

/** Doc amounts at exaggeration 1 (storybook.md "Characters", principles.md §9). §10.1 applies them. */
export interface SquashFeel {
  land: {
    amount: number;
    overshoot: number;
    squashS: number;
    overshootS: number;
    settleS: number;
    minSpeed: number;
    fullSpeed: number;
  };
  jump: { stretch: number; relax: number; relaxS: number; settleS: number };
  /** Velocity-driven stretch while airborne: rise while moving up, fall while moving down. */
  airborne: { rise: number; fall: number };
  anticipate: { amount: number; durationS: number; leanDeg: number };
  impact: { amount: number; squashS: number; jitters: number; jitterS: number };
  pickup: { scale: number; upS: number; shrinkS: number };
}

/** Paper Cutout motion amounts (ANI-10). */
export interface CutoutFeel {
  wobbleDeg: number;
  wobblePeriodS: number;
  popS: number;
  flipS: number;
  foldS: number;
  flutterHz: number;
  flutterDeg: number;
}
