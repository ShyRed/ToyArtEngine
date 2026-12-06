/**
 * The audio and MIDI import errors (TAE7111..TAE7115, M14 §4.3, M15 §8.1): a second catalog of the assets package,
 * raised only by `deno task assets:import` (`tools/assets/import_audio.ts`, `import_midi.ts`, `sidecars.ts`). It is
 * a module of its own, imported by path, so its texts never reach a Game's eager chunks with the
 * registry's `assetsErrors`. Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** The catalog templates (code, title, level, text). Tests and docs read these. */
export const audioImportErrorTemplates = {
  unreadableAudioFile: errorTemplate<{ file: string; reason: string }>()({
    code: "TAE7111",
    title: "Unreadable audio file",
    level: "error",
    what: (p) => `"${p.file}" is not a readable audio file: ${p.reason}.`,
    why: () =>
      "Audio is copied without transcoding, so the importer must read the header: WAV (PCM 16/24-bit or float 32), OGG (Vorbis or Opus) or MP3.",
    fix: () => "Re-export the sound as OGG Vorbis, MP3 or 16-bit PCM WAV.",
  }),
  tooManyAudioChannels: errorTemplate<{ file: string; channels: number }>()({
    code: "TAE7112",
    title: "Too many audio channels",
    level: "error",
    what: (p) => `"${p.file}" has ${p.channels} channels.`,
    why: () =>
      "Sounds are mono or stereo: spatial sounds are panned by the engine and the mono setting sums two channels.",
    fix: () => "Re-export the sound as mono (spatial effects) or stereo (music, ambience).",
  }),
  audioAlternateDurationMismatch: errorTemplate<
    { id: string; file: string; durationS: number; alternate: string; alternateS: number }
  >()({
    code: "TAE7113",
    title: "Audio alternates differ in duration",
    level: "warn",
    what: (p) =>
      `${p.id}: "${p.alternate}" lasts ${p.alternateS.toFixed(3)} s, "${p.file}" ${
        p.durationS.toFixed(3)
      } s.`,
    why: () =>
      "Alternate encodings must be the same sound: loop points and music sync use one duration whichever file the browser plays.",
    fix: () => "Export every encoding from the same source, or remove the stale file.",
  }),
  invalidAudioImportSettings: errorTemplate<{ file: string; count: number }>()({
    code: "TAE7114",
    title: "Invalid audio import settings",
    level: "error",
    what: (p) => `"${p.file}": ${p.count} problem(s) in import.audio.`,
    why: () =>
      "import.audio holds the playback settings of the sound (bus, loop points, tempo, jitter, voices, priority, caption) within their ranges.",
    fix: () => "Fix each listed setting (docs/architecture/m14-runtime-api.md §4.2).",
  }),
  unreadableMidiFile: errorTemplate<{ file: string; reason: string }>()({
    code: "TAE7115",
    title: "Unreadable or unsupported MIDI file",
    level: "error",
    what: (p) => `"${p.file}" is not a supported MIDI file: ${p.reason}.`,
    why: () =>
      "MIDI files are copied as they are and parsed when they first play, so the importer checks the header: a Standard MIDI File of format 0 or 1 with a ticks-per-quarter-note division and at least one track.",
    fix: () =>
      "Re-export the tune as a Standard MIDI File, format 0 or 1, with PPQ timing (not SMPTE), from your sequencer.",
  }),
} as const;

/** Typed factories for the audio import errors. */
export const audioImportErrors = defineErrors(audioImportErrorTemplates);
