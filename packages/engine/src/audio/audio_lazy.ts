/**
 * The engine's lazy audio entry (M14 contract §2.3, §16.1, ADR 0092): the one module the engine
 * loads with `import()` for audio. It carries `@toyart/audio/runtime` (handed to the `audio`
 * Resource as the runtime factory: this module has `createAudioRuntime`) and the engine glue that
 * is only needed once the runtime exists: the Listener pose, impact forwarding and caption routing
 * of `audio_wiring.ts`, the recent plays ring and the offline measurements and SFX hashing of
 * automation, the shipped SFX Presets the `audio.sfx` Console Command tweaks, and the music
 * automation's note and change rings, beat log, `started()` wait and `musicAreaSeed` (M15
 * §11.3). No eager module imports it statically, so none of it reaches a Game's eager chunks.
 *
 * @module
 */

export { createAudioRuntime } from "@toyart/audio/runtime";
export { hashSamples, SHIPPED_SFX_PRESETS } from "@toyart/procgen/sfx";
export { measureDucking, measureMono } from "./offline_measure.ts";
export { ImpactGlue } from "./audio_impact_glue.ts";
export { ListenerGlue } from "./audio_listener_glue.ts";
export { CaptionRouter } from "./audio_ui_glue.ts";
export { RecentPlays } from "./recent_plays.ts";
export { BeatLog, MusicRecords, outputTimestampClock } from "./music_records.ts";
export { startMusicBeatLog, waitForMusicStart } from "./automation_music_start.ts";
export { musicAreaSeed } from "@toyart/procgen/music";

/** Hash, length and peak of rendered samples (automation's `renderPreset`). */
export { summarizeSamples } from "./sample_summary.ts";
