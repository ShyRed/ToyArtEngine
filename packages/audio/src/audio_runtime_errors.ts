/**
 * The audio errors only the lazy runtime raises (TAE9803, TAE9805, TAE9807, TAE9808; M14 contract
 * §18, ADR 0095): a second catalog of the audio package, exported from `@toyart/audio/runtime`, so
 * its texts load with the runtime instead of a Game's eager chunks. Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate, formatDidYouMean as hint } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const audioRuntimeErrorTemplates = {
  unknownSfx: errorTemplate<{ ref: string; candidates: readonly string[] }>()({
    code: "TAE9803",
    title: "Unknown SFX Preset or feel role",
    level: "warn",
    what: (p) => `"${p.ref}" names no SFX Preset or Audio Feel role; the sound is skipped.`,
    why: (p) =>
      `Shipped and Game SFX Presets are known by name, feel roles by the active Style Preset.${
        hint(p.candidates)
      }`,
    fix: () =>
      "Define the preset (createGame({ audio: { sfxPresets } }), defineProject({ sfxPresets }) or game.audio.sfx.define) or fix the name.",
  }),
  decodeFailed: errorTemplate<{ id: string; message: string }>()({
    code: "TAE9805",
    title: "Audio decoding failed",
    level: "warn",
    what: (p) => `${p.id} could not be decoded: ${p.message}.`,
    why: () =>
      "The browser could not decode the chosen encoding (a broken file, or a format this browser lacks).",
    fix: () =>
      "Re-export the file, or add an alternate encoding with the same stem (OGG plus MP3) and run deno task assets:import.",
  }),
  sfxPresetClash: errorTemplate<{ name: string }>()({
    code: "TAE9807",
    title: "SFX Preset name clashes with a shipped preset",
    level: "error",
    what: (p) => `A Game SFX Preset is named "${p.name}".`,
    why: () => "Shipped SFX Presets cannot be replaced, only shadowed under another name.",
    fix: (p) => `Rename the Game preset, for example "${p.name}Tweak".`,
  }),
  workletUnavailable: errorTemplate<{ reason: string }>()({
    code: "TAE9808",
    title: "AudioWorklet unavailable",
    level: "warn",
    what: (p) => `The toy-synth AudioWorklet could not be used (${p.reason}).`,
    why: () =>
      "SFX variants then render on the main thread, at most one per Frame; sounds play a little later the first time.",
    fix: () =>
      "Serve the page over HTTPS or localhost and allow 'self' scripts; or pass audio: { synthWorklet: false } to silence this.",
  }),
  invalidMidi: errorTemplate<{ source: string; reason: string; offset: number }>()({
    code: "TAE9811",
    title: "Invalid MIDI file",
    level: "error",
    what: (p) => `${p.source}: ${p.reason} (byte ${p.offset}).`,
    why: () =>
      "The MIDI loader reads Standard MIDI Files of format 0 or 1 with a PPQ division, up to 1 MiB and 20 000 notes.",
    fix: () =>
      "Export the file again as a Standard MIDI File (format 0 or 1, ticks per quarter note) from your editor.",
  }),
} as const;

/** Typed factories for the runtime's audio errors. */
export const audioRuntimeErrors = defineErrors(audioRuntimeErrorTemplates);
