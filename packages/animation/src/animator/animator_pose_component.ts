/**
 * `animatorPose` (ANI-04, M04 §13.1): the derived per-Tick animation state of an animator Entity,
 * written only by `animation.animator`; render samples its pose rows. Never authored, never saved.
 *
 * The animation Plugin adds it with `animator` and removes it with `animator` through the query
 * hooks below (like `feelPose`), installed in its `setup`.
 *
 * @module
 */

import {
  type ComponentData,
  defineComponent,
  type Entity,
  field,
  type Unsubscribe,
  type World,
} from "@toyart/core";
import { bindAnimator } from "./animator_binding.ts";
import { type AnimatorRuntime, animatorRuntimeOf } from "./animator_runtime.ts";
import { presizePose } from "./pose_values.ts";

/** "animatorPose": derived per-Tick animation state of an animator Entity. Never authored, never saved. */
export const AnimatorPose = defineComponent("animatorPose", {
  doc:
    "Live animation state written by animation.animator every Tick (params, states, pose rows, morphs); render samples it. Visual, derived.",
  visual: true,
  authored: false,
  persist: false,
  fields: {
    params: field.record(field.number(), {
      doc: "Live param values (sourced params rewritten every Tick; triggers 1 until consumed).",
    }),
    layers: field.list(
      field.object({
        state: field.string({ maxLength: 32 }),
        phase: field.number({
          min: 0,
          max: 1,
          doc: "Normalized time in the state (0..1, wraps when looping).",
        }),
        stateTicks: field.integer({ min: 0, doc: "Ticks spent in the state." }),
        previous: field.string({ maxLength: 32, doc: 'State fading out ("" = none).' }),
        previousPhase: field.number({ min: 0, max: 1 }),
        fadeTicks: field.integer({
          min: 0,
          doc: "Total Ticks of the running crossfade (0 = none).",
        }),
        fadeElapsed: field.integer({ min: 0 }),
      }),
      { maxLength: 4 },
    ),
    poses: field.list(
      field.object({
        clip: field.string({ maxLength: 48 }),
        time: field.number({ min: 0, unit: "s" }),
        weight: field.number({ min: 0, max: 1 }),
        layer: field.integer({ min: 0, max: 3 }),
      }),
      {
        maxLength: 8,
        doc: "Flat sampling instructions for render; rows with weight 0 are unused.",
      },
    ),
    morphs: field.record(field.number({ min: 0, max: 1 }), {
      doc: "Procedural morph weights (blink).",
    }),
    blinkStartTick: field.tick(),
    blinkEndTick: field.tick(),
    stepFps: field.integer({ min: 0, max: 30, doc: "Resolved stop-motion rate (0 = smooth)." }),
    holdTransform: field.boolean({ doc: "Copy of animator.holdTransform for render." }),
    steppedAtTick: field.tick({ doc: "Last Tick the stepped pose changed (stop-motion)." }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    animatorPose: ComponentData<typeof AnimatorPose>;
  }
}

/** Bind `entity` now when its graph is already compiled (spawned with a preloaded graph). */
function bindIfReady(world: World, runtime: AnimatorRuntime, entity: Entity): void {
  const animator = entity.animator;
  if (animator === undefined || entity.animatorPose === undefined) return;
  const graph = runtime.library.compiled(animator.graph);
  if (graph !== undefined) {
    runtime.bindings.set(entity.id, bindAnimator(world, entity, graph, false));
  }
}

/**
 * Install the hooks: `animator` added → `animatorPose` ensured (values given at spawn are kept) and
 * pre-sized (4 layers, 8 rows; one params key per graph param and one morphs key per procedural
 * morph once the graph is compiled); `animator` removed → `animatorPose` removed. Returns their
 * removal (the Plugin's teardown).
 */
export function installAnimatorHooks(world: World): Unsubscribe {
  const runtime = animatorRuntimeOf(world);
  const animated = world.query({ with: ["animator"] });
  const evaluated = world.query({ with: ["animator", "animatorPose"] });
  const unsubscribers = [
    animated.onEntityAdded((entity) => {
      const pose = world.ensure(entity, "animatorPose");
      presizePose(pose);
      bindIfReady(world, runtime, entity);
    }),
    animated.onEntityRemoved((entity) => {
      runtime.bindings.delete(entity.id);
      runtime.reportedMissingGraph.delete(entity.id);
      if (world.isAlive(entity) && entity.animatorPose !== undefined) {
        world.remove(entity, "animatorPose");
      }
    }),
    evaluated.onEntityAdded((entity) => runtime.addToOrder(entity)),
    evaluated.onEntityRemoved((entity) => runtime.removeFromOrder(entity)),
  ];
  return () => {
    for (const unsubscribe of unsubscribers) unsubscribe();
  };
}
