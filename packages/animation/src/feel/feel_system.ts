/**
 * System `animation.feel` (M03 contract §10.4, ADR 0040): postTick, after `animation.tweens`,
 * before `core.hierarchy`, label `animation`.
 *
 * Each Tick it refreshes the World's Animation Feel Profile from the Style Vector's `animation.*`
 * channels (blends, transitions and the "reduceMotion" layer included), then, for every Entity
 * with a `feelPose`, advances the feel Components' state fields and composes their layers into
 * `feelPose` in the fixed order idle, locomotion, lean, jiggle, followThrough, airborne, squash,
 * cutout (§10.3). It reads `transform`, `parent` and Tick time only, so feel is deterministic Tick
 * data. Allocation-free (U11; the rules are in `feel_frame.ts`).
 *
 * Stop-motion (M04 §13.3 step 8): on an Entity whose `animatorPose` steps (`stepFps > 0`), the
 * layers still advance every Tick, but `feelPose` is rewritten only on its step Ticks
 * (`animatorPose.steppedAtTick`, written earlier in the Tick by `animation.animator`).
 *
 * @module
 */

import { defineSystem, type EntityWith, type World } from "@toyart/core";
import type { StyleState } from "@toyart/style";
import {
  cutoutWobbleLayer,
  flipLayer,
  flutterLayer,
  foldLayer,
  popInLayer,
  popOutLayer,
} from "./cutout_layers.ts";
import { feelStrength } from "./feel_amounts.ts";
import { type AnyFeelLayer, FeelFrame } from "./feel_frame.ts";
import { FeelPoseAccumulator } from "./feel_pose_accumulator.ts";
import { readFeelProfile } from "./feel_profile.ts";
import { bobLayer, breathLayer, pulseLayer, spinLayer, swayLayer } from "./idle_layers.ts";
import {
  followThroughLayer,
  hopLayer,
  jiggleLayer,
  leanLayer,
  rollLayer,
  waddleLayer,
} from "./motion_layers.ts";
import {
  airborneLayer,
  anticipateSquashLayer,
  impactSquashLayer,
  jumpSquashLayer,
  landSquashLayer,
  pickupSquashLayer,
} from "./squash_layers.ts";
import "./feel_pose_component.ts";
import "./cutout_motion_component.ts";
import "./follow_through_component.ts";
import "./idle_motion_component.ts";
import "./jiggle_component.ts";
import "./lean_component.ts";
import "./squash_component.ts";
import "./toy_locomotion_component.ts";

/**
 * The feel layers in their fixed composition order (§10.3): idle, locomotion, lean, jiggle,
 * followThrough, airborne, squash, cutout. Idle is one layer per flag, locomotion one per style,
 * squash one per kind and cutout one per action. Every layer is called through the one call site
 * in `evaluateEntity`, which keeps V8 from inlining them into one function: each layer is
 * optimized on its own, within its own inlining budget (allocation-free, U11).
 */
export const FEEL_LAYER_ORDER: readonly AnyFeelLayer[] = [
  breathLayer,
  swayLayer,
  bobLayer,
  spinLayer,
  pulseLayer,
  hopLayer,
  waddleLayer,
  rollLayer,
  leanLayer,
  jiggleLayer,
  followThroughLayer,
  airborneLayer,
  landSquashLayer,
  jumpSquashLayer,
  anticipateSquashLayer,
  impactSquashLayer,
  pickupSquashLayer,
  cutoutWobbleLayer,
  popInLayer,
  popOutLayer,
  flipLayer,
  foldLayer,
  flutterLayer,
];

/** Per World: the style it reads (null without the style Plugin: Diorama values) and its frame. */
interface FeelWorld {
  readonly style: StyleState | null;
  readonly frame: FeelFrame;
}

const feelWorlds = new WeakMap<World, FeelWorld>();

/** The World's feel state, created on first use (not a hot path). */
function feelWorldOf(world: World): FeelWorld {
  let state = feelWorlds.get(world);
  if (state === undefined) {
    const hasStyle = world.registry.resources().some((resource) => resource.name === "style");
    state = { style: hasStyle ? world.resource("style") : null, frame: new FeelFrame() };
    feelWorlds.set(world, state);
  }
  return state;
}

/** The pose being composed (Systems run synchronously, so one per process is enough). */
const pose = new FeelPoseAccumulator();

/** System `animation.feel`. */
export const feelSystem = defineSystem({
  phase: "postTick",
  doc:
    "Evaluates squash, lean, jiggle, idle motion, follow-through, toy locomotion and cutout motion into feelPose.",
  labels: ["animation"],
  after: ["animation.tweens"],
  before: ["core.hierarchy"],
  queries: { posed: { with: ["feelPose"] } },
  run(world, ctx) {
    const entities = ctx.queries.posed.entities;
    if (entities.length === 0) return;
    const state = feelWorldOf(world);
    const frame = state.frame;
    const profile = frame.profile;
    if (state.style !== null) readFeelProfile(profile, state.style.vector);
    frame.strength = feelStrength(profile.exaggeration, profile.motionScale);
    frame.tick = ctx.time.tick;
    frame.dt = ctx.time.fixedDelta;
    frame.t = ctx.time.elapsed;
    for (let i = 0; i < entities.length; i++) evaluateEntity(world, entities[i], frame);
  },
});

/** Compose one Entity's feel layers into its feelPose. */
function evaluateEntity(world: World, entity: EntityWith<"feelPose">, frame: FeelFrame): void {
  pose.reset();
  // Layers of one Component are adjacent, so each Component is looked up once per Entity.
  let component = "";
  let data: unknown = undefined;
  for (let i = 0; i < FEEL_LAYER_ORDER.length; i++) {
    const layer = FEEL_LAYER_ORDER[i];
    if (layer.component !== component) {
      component = layer.component;
      data = entity[layer.component];
    }
    // `data` is the layer's own Component (the cast only erases the union of layer types).
    if (data !== undefined && layer.applies(data as never, frame)) {
      layer.run(world, entity, data as never, frame, pose);
    }
  }
  const clamp = frame.profile.squashClamp;
  pose.clamp(clamp[0], clamp[1]);
  const stepped = entity.animatorPose;
  if (stepped !== undefined && stepped.stepFps > 0 && stepped.steppedAtTick !== frame.tick) return;
  pose.writeTo(entity.feelPose);
}
