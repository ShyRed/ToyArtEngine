/**
 * The SFX roles of Audio Feel (STY-11, M14 contract §13): the gameplay moments a Style Preset gives
 * a sound, played through the Sound Reference `feel.<role>`.
 *
 * @module
 */

/** Every SFX role, in the order of the M14 contract §13, then the UI sound roles of M22 §15.3. */
export const SFX_ROLES = [
  "jump",
  "land",
  "footstep",
  "pickup",
  "bump",
  "hurt",
  "uiConfirm",
  "uiHover",
  "uiMove",
  "uiBack",
  "uiOpen",
  "uiClose",
] as const;

/** One SFX role (`feel.<role>` names its sound in the active Style Preset). */
export type SfxRole = typeof SFX_ROLES[number];

/** What a role's Sound Reference must look like: an SFX Preset (`sfx.*`) or an audio Asset (`audio.*`). */
export const SFX_ROLE_SOUND: RegExp = /^(sfx|audio)\.[A-Za-z0-9][A-Za-z0-9._-]*$/;
