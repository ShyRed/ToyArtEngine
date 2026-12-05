/**
 * The TAE98xx codes the sound sources raise (M14 contract §18). The audio package's full catalog
 * (`audio_errors.ts`) lists every code; these templates are the same entries, kept here so the
 * sound sources do not depend on a file another stream writes.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** The templates of the codes the sound sources use. */
export const soundSourceErrorTemplates = {
  unknownSfxPreset: errorTemplate<{ name: string }>()({
    code: "TAE9803",
    title: "Unknown SFX Preset or feel role",
    level: "warn",
    what: (p) => `There is no SFX Preset "${p.name}".`,
    why: () => "sfx.<name> names a shipped SFX Preset or one the Game defined.",
    fix: () => "Check the name, or define the preset with game.audio.sfx.define first.",
  }),
  sfxPresetClash: errorTemplate<{ name: string }>()({
    code: "TAE9807",
    title: "SFX Preset name clashes with a shipped preset",
    level: "error",
    what: (p) => `The Game SFX Preset "${p.name}" has the name of a shipped preset.`,
    why: () => "Shipped SFX Presets cannot be replaced, so every Game hears the same sfx.<name>.",
    fix: (p) => `Give the preset another name, for example "${p.name}Tweak".`,
  }),
  workletUnavailable: errorTemplate<{ reason: string }>()({
    code: "TAE9808",
    title: "AudioWorklet unavailable; SFX render on the main thread",
    level: "warn",
    what: (p) => `SFX Variants render on the main thread: ${p.reason}.`,
    why: () =>
      "The toy-synth AudioWorklet could not be loaded, so variants render with renderSfx, one per Frame.",
    fix: () =>
      "Serve packages/audio/worklet/toy-synth-processor.js from the Game's origin; sounds still play.",
  }),
} as const;

/** Factories of the sound source errors. */
export const soundSourceErrors = defineErrors(soundSourceErrorTemplates);
