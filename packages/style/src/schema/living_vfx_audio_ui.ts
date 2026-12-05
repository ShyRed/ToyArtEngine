/**
 * Schema of the `living`, `vfx`, `audio` and `ui` sections (STY-01).
 *
 * @module
 */

import { field, type Fields } from "@toyart/core";
import { SFX_ROLES } from "../sfx_roles.ts";
import { ratio } from "./field_helpers.ts";

/** Fields of LivingStyle. */
export const livingFields = {
  faces: field.boolean({ doc: "Living props get faces." }),
  blinkIntervalS: field.range({ min: 0, max: 60, unit: "s", doc: "Random blink interval." }),
  beatBop: field.object({
    enabled: field.boolean({ doc: "Beat bop on or off." }),
    squash: ratio("Squash amount per beat."),
    fallbackBpm: field.number({ min: 0, max: 400, doc: "Internal clock without music." }),
  }, { doc: "Props bop to the music beat." }),
  awakenTags: field.list(field.string({ maxLength: 64, doc: "Decor tag." }), {
    maxLength: 64,
    doc: "Decor with these tags gets faces and beat bop during transformation events.",
  }),
} satisfies Fields;

/** Fields of VfxStyle. */
export const vfxFields = {
  gravityScale: field.number({ min: -10, max: 10, doc: "Particle gravity multiplier." }),
  sizeScale: ratio("Particle size multiplier.", 10),
  countScale: ratio("Particle count multiplier.", 10),
  palette: field.list(field.color({ doc: "Palette slot id." }), {
    maxLength: 64,
    doc: "Palette slots particles pick colors from.",
  }),
} satisfies Fields;

/** Fields of AudioFeel. */
export const audioFields = {
  reverb: field.object({
    decayS: field.number({ min: 0, max: 20, unit: "s", doc: "Reverb decay." }),
    wet: ratio("Reverb wet mix."),
  }, { doc: "Room reverb." }),
  buses: field.object({
    music: field.number({ min: -60, max: 12, doc: "Music trim in dB." }),
    sfx: field.number({ min: -60, max: 12, doc: "SFX trim in dB." }),
    ui: field.number({ min: -60, max: 12, doc: "UI trim in dB." }),
    ambience: field.number({ min: -60, max: 12, doc: "Ambience trim in dB." }),
  }, { doc: "Bus level trims in dB." }),
  musicStyle: field.string({ maxLength: 64, doc: "Sequencer style id (audio-style.md)." }),
  listener: field.enum(["target", "cameraPlane"], {
    doc: 'Where the Listener sits: "target" (camera target) or "cameraPlane" (camera x, target y).',
  }),
  stereoWidth: ratio("Lateral panning width (0 = centered, 1 = full width)."),
  sfx: field.object({
    pitchSemitones: field.number({
      min: -12,
      max: 12,
      doc: "Added to every SFX Preset's pitch, in semitones.",
    }),
    roles: field.record(
      field.string({ maxLength: 128, doc: "Sound Reference (sfx.* or audio.*)." }),
      { keys: SFX_ROLES, doc: "Sound Reference per SFX role, played as feel.<role>." },
    ),
  }, { doc: "SFX character: pitch offset and role sounds." }),
} satisfies Fields;

/** The `ui.colors` token keys, written as `--toy-color-<key>`. */
export const UI_COLOR_KEYS = [
  "panel",
  "border",
  "primary",
  "on-primary",
  "secondary",
  "on-secondary",
  "success",
  "warning",
  "danger",
  "text",
  "focus",
] as const;

/** Fields of UiTokens. */
export const uiFields = {
  radius: field.object({
    s: field.number({ min: 0, max: 100, unit: "px", doc: "Small radius." }),
    m: field.number({ min: 0, max: 100, unit: "px", doc: "Medium radius." }),
    l: field.number({ min: 0, max: 100, unit: "px", doc: "Large radius." }),
  }, { doc: "Corner radii." }),
  borderWidth: field.number({ min: 0, max: 16, unit: "px", doc: "Border width." }),
  depth: field.number({ min: 0, max: 32, unit: "px", doc: "Toy depth (pressable shadow)." }),
  fontDisplay: field.string({ maxLength: 200, doc: "CSS font stack for headlines and buttons." }),
  fontBody: field.string({ maxLength: 200, doc: "CSS font stack for body text." }),
  colors: field.record(field.hex({ doc: "Token color." }), {
    keys: UI_COLOR_KEYS,
    doc: "UI color tokens.",
  }),
} satisfies Fields;
