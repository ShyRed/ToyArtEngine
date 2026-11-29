/**
 * Feel Component `cutoutMotion` (ANI-10, M03 contract §10.2). Visual.
 *
 * @module
 */

import { type ComponentData, defineComponent, field } from "@toyart/core";

/** Idle wobble plus pop-in/out, flip, fold and flutter for Paper Cutouts. */
export const CutoutMotion = defineComponent("cutoutMotion", {
  doc: "Idle wobble plus pop-in/out, flip, fold and flutter for Paper Cutouts (ANI-10).",
  visual: true,
  fields: {
    wobble: field.boolean({ default: true }),
    action: field.enum(["none", "popIn", "popOut", "flip", "fold", "flutter"], {
      default: "none",
      runtime: true,
      doc: "State: the running action, written by playCutout().",
    }),
    actionStartTick: field.tick({ doc: "State: Tick the running action started; -1 = never." }),
    phase: field.number({ default: -1 }),
  },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    cutoutMotion: ComponentData<typeof CutoutMotion>;
  }
}
