/**
 * `animator` (ANI-04, M04 §13.1, ADR 0047): plays an Animation Graph on the Entity's skinned model.
 * Purely authored: the live state is in the derived `animatorPose`.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** "animator": plays an Animation Graph on the Entity's skinned model. Authored data only (ADR 0047). */
export const Animator = defineComponent("animator", {
  doc:
    "Plays an Animation Graph on this Entity's skinned model: states, blends, events, morphs; evaluated per Tick into animatorPose.",
  visual: true,
  fields: {
    graph: field.assetId("animationGraph", { doc: "The Animation Graph (anim.*)." }),
    speed: field.number({ default: 1, min: 0, max: 4, doc: "Playback rate multiplier." }),
    steppingFps: field.integer({
      default: 0,
      min: 0,
      max: 30,
      doc: "Stop-motion rate; 0 = the Style Preset's animation.steppingFps (0 there = smooth).",
    }),
    holdTransform: field.boolean({
      default: false,
      doc:
        "Stop-motion also holds the drawn transform between steps (props); characters keep false so camera follow stays smooth.",
    }),
    params: field.record(field.number(), {
      doc:
        "Initial values of unsourced graph params (booleans as 0/1). Live values are in animatorPose.params.",
    }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    animator: ComponentData<typeof Animator>;
  }
}
