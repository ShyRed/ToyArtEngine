/**
 * The SFX synth's error (TAE7950, M14 contract §18). A separate small catalog so
 * `@toyart/procgen/sfx` (which also runs in the AudioWorklet) carries only this text;
 * `procgenErrors` (`procgen_errors.ts`) lists it with every other TAE79xx code.
 *
 * @module
 */

// By file, not the `@toyart/core` barrel: the AudioWorklet bundle must not carry core ECS.
import { defineErrors, errorTemplate } from "../../../core/src/errors/define_errors.ts";

/** The templates of the SFX errors (part of `procgenErrorTemplates`). */
export const sfxErrorTemplates = {
  invalidSfxPreset: errorTemplate<
    { preset: string; path: string; reason: string; more: number }
  >()({
    code: "TAE7950",
    title: "Invalid SFX Preset",
    level: "error",
    what: (p) =>
      `SFX Preset "${p.preset}": ${p.path}: ${p.reason}.` +
      (p.more > 0 ? ` (${p.more} more problem${p.more === 1 ? "" : "s"} below)` : ""),
    why: () =>
      "SFX Presets are data the SFX synth renders; their layers, envelopes, pitches and filters have fixed limits (M14 §9.1).",
    fix: () => "Fix the value at the named path; every problem is listed below.",
  }),
} as const;

/** Typed factories for the SFX errors. */
export const sfxErrors = defineErrors(sfxErrorTemplates);
