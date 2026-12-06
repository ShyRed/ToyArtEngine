/**
 * @toyart/audio: sound for toy worlds (M14 contract docs/architecture/m14-runtime-api.md).
 *
 * This eager module holds what every Game needs at startup and nothing that touches Web Audio
 * nodes (ADR 0092): the six audio Components (`musicZone` since M15), the public types and TUNED
 * constants, Sound References, the TAE98xx error catalog, the lifecycle, the `game.audio` facade,
 * the Plugin with its delegating Systems and the `audio` and `midi` Asset loaders (the `midi`
 * loader keeps bytes; parsing is lazy). The mixer, voices, spatial audio, music and the MIDI parser
 * live in `@toyart/audio/runtime`, loaded with `import()` and handed to
 * `world.resource("audio").attach(runtime)`. Unit tests use `@toyart/audio/testing`.
 *
 * @module
 */

import type { PackageInfo } from "@toyart/core";

/** Package description. */
export const audioInfo: PackageInfo = {
  name: "@toyart/audio",
  version: "0.0.0",
  dependsOn: ["@toyart/core", "@toyart/style", "@toyart/procgen", "@toyart/assets"],
};

export {
  type AudioState,
  type AudioStats,
  BUS_NAMES,
  type BusName,
  type CaptionCue,
  type DuckRule,
  type ListenerPose,
  type MixSnapshot,
  PLAY_BUS_NAMES,
  type PlayBusName,
  type PlayOptions,
  type SoundId,
  type SoundRef,
} from "./src/audio_types.ts";
export type {
  AudioApi,
  AudioLifecycleEnvironment,
  AudioOptions,
  BusControl,
  MidiPlayOptions,
  MixerApi,
  MusicApi,
  MusicBeatEvent,
  MusicClockApi,
  MusicLayerInfo,
  MusicPlayOptions,
  MusicPrepareTarget,
  MusicScoreOptions,
  MusicSectionEvent,
  MusicStyleOptions,
} from "./src/audio_api.ts";
export type { MusicStats } from "./src/audio_types.ts";
export { createMusicTime, MUSIC_TIME_RESOURCE, type MusicTime } from "./src/music/music_time.ts";
export {
  MusicBeat,
  type MusicEventSink,
  MusicSectionChanged,
  type MusicTimeAudio,
  MusicTimeEmitter,
} from "./src/music/music_time_system.ts";
export type { MusicChangeRecord, MusicNoteRecord } from "./src/music/music_stats.ts";
export type { MidiNote, MidiScoreOptions, MidiSong, MidiTempo } from "./src/midi/midi_types.ts";
export type {
  DrumPiece,
  DrumToyInstrument,
  MusicLayerName,
  MusicLayerSpec,
  MusicNote,
  MusicScore,
  MusicSectionSpec,
  MusicSong,
  MusicStyle,
  MusicTempoChange,
  PitchedToyInstrument,
  ToyInstrument,
} from "@toyart/procgen";
export type {
  BedChannel,
  ContactImpactEvent,
  ImpactBodyInfo,
  ResolvedAudioFeel,
  SfxApi,
  SynthApi,
} from "./src/runtime/runtime_types.ts";
export type {
  AudioClipHandle,
  AudioClipSource,
  AudioQualityLevel,
  AudioRuntimeFactory,
  AudioRuntimeHandle,
  AudioRuntimeOptions,
  AudioRuntimeStats,
  AudioSettingsInput,
  AudioVoiceStart,
} from "./src/runtime/runtime_handle.ts";
export * from "./src/audio_constants.ts";
export { audioErrors, audioErrorTemplates } from "./src/audio_errors.ts";
export {
  FEEL_ROLES,
  type FeelRole,
  isSoundRef,
  type ParsedSoundRef,
  parseSoundRef,
  SFX_NAME_PATTERN,
  tryParseSoundRef,
} from "./src/sound_ref.ts";
export { AudioSource } from "./src/components/audio_source.ts";
export { AudioListener } from "./src/components/audio_listener.ts";
export {
  REVERB_ZONE_PRESETS,
  ReverbZone,
  type ReverbZonePreset,
} from "./src/components/reverb_zone.ts";
export { AmbienceZone, MAX_AMBIENCE_EMITTERS } from "./src/components/ambience_zone.ts";
export { ImpactSound, type Surface, SURFACES } from "./src/components/impact_sound.ts";
export { MUSIC_ZONE_KINDS, MusicZone, type MusicZoneKind } from "./src/components/music_zone.ts";
export { AUDIO_COMPONENTS } from "./src/components/audio_components.ts";
export type {
  AudioAlternate,
  AudioClip,
  AudioImportSettings,
  AudioMeta,
  AudioMime,
} from "./src/assets/audio_clip.ts";
export {
  type AudioAssetLoader,
  type AudioLoaderOptions,
  type CanPlayType,
  createAudioLoader,
  onClipDisposed,
} from "./src/assets/audio_loader.ts";
export type { MidiClip } from "./src/assets/midi_clip.ts";
export { createMidiLoader, type MidiAssetLoader } from "./src/assets/midi_loader.ts";
export { AudioLifecycle, browserLifecycleEnvironment } from "./src/lifecycle/audio_lifecycle.ts";
export {
  AudioFacade,
  type AudioResource,
  type MusicRecordListeners,
} from "./src/lifecycle/audio_facade.ts";
export {
  AUDIO_SYSTEM_LABEL,
  type AudioPluginSettings,
  createAudioPlugin,
  resolveAudioOptions,
} from "./src/lifecycle/audio_plugin.ts";
