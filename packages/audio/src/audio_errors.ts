/**
 * The audio error catalog (TAE98xx, ADR 0095; M14 contract §18). Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate, formatDidYouMean as hint } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const audioErrorTemplates = {
  audioUnavailable: errorTemplate<{ reason: string }>()({
    code: "TAE9801",
    title: "Audio unavailable",
    level: "warn",
    what: (p) => `This Game played a sound, but audio is unavailable (${p.reason}).`,
    why: () =>
      "Headless Games, browsers without Web Audio and createGame({ audio: false }) play nothing; every play returns 0.",
    fix: () =>
      "Nothing to fix for headless runs. In a browser, leave the audio option out (or pass {}) to enable sound.",
  }),
  notASoundReference: errorTemplate<{ ref: string; site: string }>()({
    code: "TAE9802",
    title: "Not a Sound Reference",
    level: "error",
    what: (p) => `${p.site} got "${p.ref}".`,
    why: () =>
      'A Sound Reference is "audio.<name>" (an audio Asset ID), "sfx.<presetName>" (an SFX Preset, camelCase) or "feel.<role>" (a role of the active Style Preset: jump, land, footstep, pickup, bump, hurt, uiConfirm, uiHover).',
    fix: () =>
      'Use one of the three forms, for example "audio.garden-music", "sfx.boing" or "feel.jump".',
  }),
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
  musicNotAnAsset: errorTemplate<{ ref: string }>()({
    code: "TAE9804",
    title: "Music track is not an audio Asset",
    level: "error",
    what: (p) => `game.audio.music.play("${p.ref}").`,
    why: () =>
      "Music plays decoded audio Assets on reserved channels; SFX Presets and feel roles are short rendered sounds.",
    fix: () =>
      'Import the track as an audio Asset (content/source/**.ogg) and play "audio.<name>"; play SFX with game.audio.play.',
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
  unknownSnapshot: errorTemplate<{ name: string; candidates: readonly string[] }>()({
    code: "TAE9806",
    title: "Unknown Mix Snapshot",
    level: "error",
    what: (p) => `game.audio.mixer.setSnapshot("${p.name}").`,
    why: (p) => `No Mix Snapshot has this name.${hint(p.candidates)}`,
    fix: () =>
      "Use pause or underwater, or define it first (createGame({ audio: { snapshots } }) or mixer.defineSnapshot).",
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
  invalidAudioOption: errorTemplate<{ option: string; value: string; expected: string }>()({
    code: "TAE9809",
    title: "Invalid audio option",
    level: "warn",
    what: (p) => `${p.option} is ${p.value}; the default is used.`,
    why: (p) => `It must be ${p.expected}.`,
    fix: (p) => `Pass ${p.expected}, or leave the option out.`,
  }),
} as const;

/** Typed factories for every audio error. */
export const audioErrors = defineErrors(audioErrorTemplates);
