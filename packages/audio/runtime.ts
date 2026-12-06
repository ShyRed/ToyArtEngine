/**
 * `@toyart/audio/runtime` (M14 contract §2.1, ADR 0092): everything that touches Web Audio nodes.
 * Loaded lazily (`import()` at Game start, never awaited by startup) and never reachable from an
 * eager module. Whoever loads it hands it to the `audio` Resource:
 *
 * ```ts
 * import("@toyart/audio/runtime").then((runtime) => world.resource("audio").attach(runtime));
 * ```
 *
 * The Resource then calls {@link createAudioRuntime} with the unlocked `AudioContext`. The runtime's
 * engine-glue API (on {@link AudioRuntime}, reached as `world.resource("audio")`'s buffered
 * methods): `setListenerPose(pose)` once per Frame after the camera, `setQuality(level)` on Quality
 * changes, `setFeel(feel)` when style's version changes, `applySettings({ volumes, mono })` from
 * settings v2, `handleImpacts(world, events, bodies)` in postTick; the Plugin's Systems call
 * `updateSources(world, query)` and `updateFrame(world)`. Caption cues reach
 * `game.audio.onCaption` through `AudioRuntimeOptions.onCaption`. M15 adds the music runtime
 * (`RuntimeMusic` behind `game.audio.music`), the Music Clock and the pure music helpers below, and
 * `parseMidi` / `midiToScore`; the engine's `audio.musicTime` System calls `readMusicTime(target)`,
 * `nextMusicBeatAfter(afterS, out)` and `musicHeardTime()` on the runtime.
 *
 * @module
 */

export { AudioRuntime, createAudioRuntime } from "./src/runtime/audio_runtime.ts";
/** The errors only the runtime raises (TAE9803, TAE9805, TAE9807, TAE9808). */
export { audioRuntimeErrors, audioRuntimeErrorTemplates } from "./src/audio_runtime_errors.ts";
export { createMixer, Mixer, type MixerOptions } from "./src/mixer/mixer.ts";
export { MixerBus } from "./src/mixer/bus.ts";
export { DecodeCache } from "./src/runtime/decode_cache.ts";
export { DEFAULT_AUDIO_FEEL } from "./src/runtime/default_feel.ts";
export { type VoiceGrant, VoicePool, type VoiceRequest } from "./src/voices/voice_pool.ts";
export {
  type DuckEvent,
  duckEvents,
  type DuckHold,
  duckHolds,
  type DuckInterval,
} from "./src/mixer/duck_schedule.ts";
export { listenerYaw, toListenerSpace } from "./src/spatial/listener_space.ts";
export {
  type LoopPoints,
  musicLoopPoints,
  nextBoundary,
  trackPosition,
} from "./src/music/music_timing.ts";
export { dbToGain, gainToDb } from "./src/mixer/gain_math.ts";
export { MusicClock } from "./src/music/music_clock.ts";
export { barOfBeat, barsSeconds, barTime, nextSwitchBar, syncTime } from "./src/music/bar_math.ts";
export {
  LayerPlan,
  type LayerState,
  layerWanted,
  type MutableLayerState,
  planLayers,
} from "./src/music/layer_plan.ts";
export { HeardClock, type OutputClock } from "./src/music/heard_time.ts";
export { type MusicTimeInput, writeMusicTime } from "./src/music/music_time_writer.ts";
export { MusicTimeline, type TimelineBeat } from "./src/music/music_timeline.ts";
export {
  type MusicRuntimeSeams,
  RuntimeMusic,
  type RuntimeMusicOptions,
} from "./src/music/runtime_music.ts";
export type { MusicChangeRecord, MusicNoteRecord } from "./src/music/music_stats.ts";
export type { NoteRenderer } from "./src/music/note_bank.ts";
export type { ProcgenMusicLoader, ProcgenMusicModule } from "./src/music/music_library.ts";
export type { MusicTimers } from "./src/music/music_timers.ts";
export type { MidiParsers } from "./src/music/midi_scores.ts";
export { parseMidi } from "./src/midi/midi_parse.ts";
export { midiToScore } from "./src/midi/midi_score.ts";
export type {
  AudioRuntimeCore,
  BedChannel,
  MixerNodes,
  ResolvedPlay,
  SoundSources,
} from "./src/runtime/runtime_types.ts";
