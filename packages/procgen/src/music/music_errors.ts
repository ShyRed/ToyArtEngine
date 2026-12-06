/**
 * The music errors of procgen (TAE7960–7962, M15 contract §13). A separate small catalog so
 * `@toyart/procgen/music` carries only these texts; `procgenErrors` (`procgen_errors.ts`) lists
 * them with every other TAE79xx code.
 *
 * @module
 */

// By file, not the `@toyart/core` barrel, like the SFX synth's catalog.
import { defineErrors, errorTemplate } from "../../../core/src/errors/define_errors.ts";

/** The templates of the music errors (part of `procgenErrorTemplates`). */
export const musicErrorTemplates = {
  invalidMusicStyle: errorTemplate<
    { style: string; path: string; reason: string; more: number }
  >()({
    code: "TAE7960",
    title: "Invalid Music Style",
    level: "error",
    what: (p) =>
      `Music Style "${p.style}": ${p.path}: ${p.reason}.` +
      (p.more > 0 ? ` (${p.more} more problem${p.more === 1 ? "" : "s"} below)` : ""),
    why: () =>
      "Music Styles are the sequencer's rules: tempo range, keys, scales, progressions, form, layers and melody shares have fixed limits (M15 §7.1).",
    fix: () => "Fix the value at the named path; every problem is listed below.",
  }),
  invalidToyInstrument: errorTemplate<
    { instrument: string; path: string; reason: string; more: number }
  >()({
    code: "TAE7961",
    title: "Invalid Toy Instrument",
    level: "error",
    what: (p) =>
      `Toy Instrument "${p.instrument}": ${p.path}: ${p.reason}.` +
      (p.more > 0 ? ` (${p.more} more problem${p.more === 1 ? "" : "s"} below)` : ""),
    why: () =>
      "A Toy Instrument is an SFX Preset with a base note and a range within ±24 semitones of it, or a drum kit that names all eight pieces (M15 §6.1).",
    fix: () => "Fix the value at the named path; every problem is listed below.",
  }),
  invalidMusicScore: errorTemplate<
    { score: string; path: string; reason: string; more: number }
  >()({
    code: "TAE7962",
    title: "Invalid Music Score",
    level: "error",
    what: (p) =>
      `Music Score "${p.score}": ${p.path}: ${p.reason}.` +
      (p.more > 0 ? ` (${p.more} more problem${p.more === 1 ? "" : "s"} below)` : ""),
    why: () =>
      "A Music Score names its layers and sections once, refers only to them, and keeps notes inside their section (M15 §3.2).",
    fix: () => "Fix the value at the named path; every problem is listed below.",
  }),
} as const;

/** Typed factories for the music errors. */
export const musicErrors = defineErrors(musicErrorTemplates);
