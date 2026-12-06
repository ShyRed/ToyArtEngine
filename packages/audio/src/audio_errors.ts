/**
 * The audio error catalog (TAE98xx, ADR 0095; M14 contract §18): the errors the eager facade,
 * Plugin and Sound Ref parser raise. The ones only the lazy runtime raises (TAE9803, TAE9805,
 * TAE9807, TAE9808) are in `audio_runtime_errors.ts`, so their texts load with the runtime.
 * Docs: docs/errors.md.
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
  unknownSnapshot: errorTemplate<{ name: string; candidates: readonly string[] }>()({
    code: "TAE9806",
    title: "Unknown Mix Snapshot",
    level: "error",
    what: (p) => `game.audio.mixer.setSnapshot("${p.name}").`,
    why: (p) => `No Mix Snapshot has this name.${hint(p.candidates)}`,
    fix: () =>
      "Use pause or underwater, or define it first (createGame({ audio: { snapshots } }) or mixer.defineSnapshot).",
  }),
  invalidAudioOption: errorTemplate<{ option: string; value: string; expected: string }>()({
    code: "TAE9809",
    title: "Invalid audio option",
    level: "warn",
    what: (p) => `${p.option} is ${p.value}; the default is used.`,
    why: (p) => `It must be ${p.expected}.`,
    fix: (p) => `Pass ${p.expected}, or leave the option out.`,
  }),
  unknownMusic: errorTemplate<
    { kind: string; name: string; candidates: readonly string[] }
  >()({
    code: "TAE9810",
    title: "Unknown Music Style, score, section or Toy Instrument",
    level: "warn",
    what: (p) => `No ${p.kind} is named "${p.name}"; it is skipped.`,
    why: (p) =>
      `Shipped and Game music data are known by name: Music Styles (cozy-village, bouncy-meadow), Toy Instruments, defined scores and the sections of the current score.${
        hint(p.candidates)
      }`,
    fix: () =>
      "Fix the name, or define it first (createGame({ audio: { musicStyles, musicInstruments, musicScores } }), defineProject or game.audio.music.define*).",
  }),
  stemTooShort: errorTemplate<
    { stem: string; section: string; stemS: number; sectionS: number }
  >()({
    code: "TAE9812",
    title: "Stem shorter than its Music Section",
    level: "warn",
    what: (p) =>
      `Stem ${p.stem} is ${p.stemS.toFixed(3)} s, section "${p.section}" is ${
        p.sectionS.toFixed(3)
      } s; the rest is silence.`,
    why: () =>
      "Stems loop with their section so all layers stay in phase; a shorter file leaves a gap before each loop.",
    fix: () =>
      "Export every stem of a section at the section length (bars × beats per bar × 60 / bpm), or shorten the section.",
  }),
  notAMidiAsset: errorTemplate<{ ref: string }>()({
    code: "TAE9813",
    title: "Not a MIDI Asset",
    level: "error",
    what: (p) => `game.audio.music.playMidi("${p.ref}").`,
    why: () =>
      'playMidi plays a midi Asset ("midi.<name>", a .mid file in the Content Folder) or the bytes of a Standard MIDI File.',
    fix: () =>
      "Import the file as content/source/**.mid and pass its Asset ID, or pass a Uint8Array of the file.",
  }),
} as const;

/** Typed factories for every audio error. */
export const audioErrors = defineErrors(audioErrorTemplates);
