/**
 * The engine's lazy audio entry (M14 contract §2.3, §16.1, ADR 0092): the one module the engine
 * loads with `import()` for audio. It carries `@toyart/audio/runtime` (handed to the `audio`
 * Resource as the runtime factory: this module has `createAudioRuntime`) and the engine glue that
 * needs runtime or SFX code: the offline measurements and SFX hashing of automation and the
 * shipped SFX Presets the `audio.sfx` Console Command tweaks. No eager module imports it
 * statically, so none of it reaches a Game's eager chunks.
 *
 * @module
 */

export { createAudioRuntime } from "@toyart/audio/runtime";
export { hashSamples, SHIPPED_SFX_PRESETS } from "@toyart/procgen/sfx";
export { measureDucking, measureMono } from "./offline_measure.ts";

/** Hash, length and peak of rendered samples (automation's `renderPreset`). */
export { summarizeSamples } from "./sample_summary.ts";
