/**
 * The Audio Feel the runtime uses until the engine glue sets the resolved one (M14 contract §13):
 * the Diorama Style Preset's values.
 *
 * @module
 */

import type { ResolvedAudioFeel } from "./runtime_types.ts";

/** Diorama's Audio Feel (§13 table). */
export const DEFAULT_AUDIO_FEEL: ResolvedAudioFeel = Object.freeze({
  reverb: Object.freeze({ decayS: 0.9, wet: 0.14 }),
  buses: Object.freeze({ music: 0, sfx: 0, ui: 0, ambience: 0 }),
  listener: "target",
  stereoWidth: 1,
  sfx: Object.freeze({
    pitchSemitones: 0,
    roles: Object.freeze({
      jump: "sfx.boing",
      land: "sfx.feltThump",
      footstep: "sfx.feltThump",
      pickup: "sfx.plink",
      bump: "sfx.bonk",
      hurt: "sfx.hurt",
      uiConfirm: "sfx.uiClick",
      uiHover: "sfx.uiTick",
      // UI sound roles (M22 §15.3, TUNED).
      uiMove: "sfx.uiTick",
      uiBack: "sfx.plasticClick",
      uiOpen: "sfx.pop",
      uiClose: "sfx.whoosh",
    }),
  }),
});
