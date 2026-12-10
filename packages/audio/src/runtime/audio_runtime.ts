/**
 * The audio runtime (M14 contract §5–§8, §20.2): composes the mixer, decode cache, sound
 * resolver, voice player, spatial update, music (tracks and scores, M15 §9), bed channels,
 * `audioSource` voices and the sound sources (SFX, reverb, zones, impacts). Lazy: only `@toyart/audio/runtime` reaches it.
 *
 * It is both the {@link AudioRuntimeHandle} the eager shell drives and the {@link AudioRuntimeCore}
 * the sound sources are written against.
 *
 * @module
 */

import {
  createCountedQueue,
  getLogger,
  isToyArtError,
  type Logger,
  type Query,
  type World,
} from "@toyart/core";
import { onClipDisposed } from "../assets/audio_loader.ts";
import {
  MAX_VOICES,
  MAX_VOICES_LOW,
  MUSIC_NOTE_SLOTS,
  MUSIC_NOTE_SLOTS_LOW,
} from "../audio_constants.ts";
import type { CaptionCue, PlayBusName, PlayOptions, SoundId, SoundRef } from "../audio_types.ts";
import { createMixer, type Mixer } from "../mixer/mixer.ts";
import { midiToScore } from "../midi/midi_score.ts";
import { parseMidi } from "../midi/midi_parse.ts";
import type { MusicTime } from "../music/music_time.ts";
import type { TimelineBeat } from "../music/music_timeline.ts";
import type { NoteRenderer } from "../music/note_bank.ts";
import { RuntimeMusic } from "../music/runtime_music.ts";
import { SfxRenderer } from "../synth/offline_render.ts";
import { createSoundSources } from "../sources/sound_sources.ts";
import { ListenerState } from "../spatial/listener_pose.ts";
import { updateSpatialVoices } from "../spatial/spatial_system.ts";
import { VoicePlayer } from "../voices/playback.ts";
import { LoopChannel } from "./bed_channel.ts";
import { DecodeCache, defaultOfflineContext } from "./decode_cache.ts";
import { DEFAULT_AUDIO_FEEL } from "./default_feel.ts";
import { requestToOptions, withDistances } from "./play_overrides.ts";
import type {
  AudioQualityLevel,
  AudioRuntimeHandle,
  AudioRuntimeOptions,
  AudioRuntimeStats,
  AudioSettingsInput,
  AudioVoiceStart,
} from "./runtime_handle.ts";
import type {
  AudioRuntimeCore,
  BedChannel,
  ContactImpactEvent,
  ImpactBodyInfo,
  ResolvedAudioFeel,
  ResolvedPlay,
  SfxApi,
  SoundSources,
  SynthApi,
} from "./runtime_types.ts";
import { type SourceDistances, SourceVoices } from "./source_voices.ts";
import { SoundResolver } from "./sound_resolver.ts";
import type { SfxVariation } from "@toyart/procgen";
import type { ListenerPose } from "../audio_types.ts";
import type { VoiceSlot } from "../voices/voice_slots.ts";

/** The reused record of {@link AudioRuntimeOptions.onVoiceStart}. */
type MutableVoiceStart = { -readonly [K in keyof AudioVoiceStart]: AudioVoiceStart[K] };

/** The runtime behind `game.audio` once the context exists. */
export class AudioRuntime implements AudioRuntimeHandle, AudioRuntimeCore {
  readonly context: BaseAudioContext;
  readonly log: Logger;
  readonly mixer: Mixer;
  readonly music: RuntimeMusic;
  /** Since M24 (§3.4): the `sfx-renders` Work Queue (SFX Variant renders in flight). */
  readonly sfxRenders = createCountedQueue("sfx-renders");
  readonly #listener = new ListenerState();
  readonly #player: VoicePlayer;
  readonly #decode: DecodeCache;
  readonly #resolver: SoundResolver;
  readonly #sources: SoundSources;
  readonly #sourceVoices: SourceVoices;
  readonly #beds = new Set<LoopChannel>();
  readonly #onCaption: (cue: CaptionCue) => void;
  readonly #maxVoices: number;
  readonly #unsubscribeClips: () => void;
  #feel: ResolvedAudioFeel = DEFAULT_AUDIO_FEEL;
  #running = false;
  #sourcesStarted = false;

  constructor(context: BaseAudioContext, options: AudioRuntimeOptions = {}) {
    this.context = context;
    this.log = options.log ?? getLogger("audio");
    this.#onCaption = options.onCaption ?? (() => {});
    this.#maxVoices = options.maxVoices ?? MAX_VOICES;
    this.mixer = createMixer(context, { ducking: options.ducking, snapshots: options.snapshots });
    const offline = options.createOfflineContext === undefined
      ? defaultOfflineContext()
      : options.createOfflineContext;
    this.#decode = new DecodeCache(context, offline, this.log);
    this.#unsubscribeClips = onClipDisposed((clip) => this.#decode.drop(clip));
    this.#player = new VoicePlayer({
      context,
      mixer: this.mixer,
      ducking: this.mixer.ducking,
      listener: this.#listener,
      emitCaption: (cue) => this.emitCaption(cue),
      ...(options.onVoiceStart === undefined
        ? {}
        : { voiceStarted: voiceStartReporter(options.onVoiceStart) }),
    }, this.#maxVoices);
    this.#resolver = new SoundResolver({
      log: this.log,
      feel: () => this.#feel,
      sources: () => this.#sources,
      clips: options.clips ?? null,
      decode: this.#decode,
      baseSeed: options.seed ?? 0,
    });
    this.music = new RuntimeMusic({
      context,
      musicInput: this.mixer.busInput("music"),
      resolver: this.#resolver,
      clips: options.clips ?? null,
      log: this.log,
      feel: () => this.#feel,
      renderer: options.music?.noteRenderer ??
        lazyRenderer(() =>
          new SfxRenderer({
            context,
            log: this.log,
            useWorklet: options.synthWorklet ?? true,
            work: this.sfxRenders,
          })
        ),
      midi: { parseMidi, midiToScore },
      seams: options.music,
      onNote: options.onMusicNote,
      onChange: options.onMusicChange,
    });
    this.#sourceVoices = new SourceVoices({
      playSource: (sound, playOptions, distances) =>
        this.#playSource(sound, playOptions, distances),
      stop: (id, fadeS) => this.stop(id, fadeS),
      setVolume: (id, volumeDb, fadeS) => this.setVolume(id, volumeDb, fadeS),
      setPitch: (id, pitch, fadeS) => this.setPitch(id, pitch, fadeS),
      isPlaying: (id) => this.isPlaying(id),
    }, this.log);
    this.#sources = (options.createSources ?? createSoundSources)(this, {
      sfxPresets: options.sfxPresets ?? [],
      synthWorklet: options.synthWorklet ?? true,
      music: this.music.zoneTarget,
    });
  }

  /** True while the context runs (lifecycle `running`). */
  get running(): boolean {
    return this.#running;
  }
  /** The Listener pose of this Frame. */
  get listener(): ListenerPose {
    return this.#listener;
  }
  /** The resolved Audio Feel. */
  get feel(): ResolvedAudioFeel {
    return this.#feel;
  }
  /** `game.audio.sfx` (from the sound sources). */
  get sfx(): SfxApi {
    return this.#sources.sfx;
  }
  /** `game.audio.synth` (from the sound sources). */
  get synth(): SynthApi {
    return this.#sources.synth;
  }

  /** Current time on the audio clock, s. */
  now(): number {
    return this.context.currentTime;
  }

  setRunning(running: boolean): void {
    this.#running = running;
    this.#player.setRunning(running);
    this.music.setRunning(running);
    if (!running) return;
    for (const bed of this.#beds) bed.start();
    if (!this.#sourcesStarted) {
      this.#sourcesStarted = true;
      this.#sources.start().catch((error) => this.log.warn(String(error)));
    }
  }

  play(sound: SoundRef, options: PlayOptions = {}): SoundId {
    const resolved = this.#resolver.resolve(sound, options);
    return resolved === null ? 0 : this.#player.play(resolved, resolved.buffer);
  }

  playBuffer(buffer: AudioBuffer, request: ResolvedPlay): SoundId {
    return this.#player.play({ request, optionDb: 0, optionPitch: 1 }, buffer);
  }

  playRef(
    sound: string,
    request: Partial<ResolvedPlay> & { readonly variation?: SfxVariation },
  ): SoundId {
    try {
      const resolved = this.#resolver.resolve(sound, requestToOptions(request), "playRef");
      if (resolved === null) return 0;
      const merged = withDistances(resolved, request.spatial ?? null);
      return this.#player.play(merged, resolved.buffer);
    } catch (error) {
      this.log.error(isToyArtError(error) ? error : String(error));
      return 0;
    }
  }

  playBed(buffer: AudioBuffer, volumeDb: number): BedChannel {
    const bed = new LoopChannel(this.context, buffer, this.mixer.busInput("ambience"), volumeDb);
    this.#beds.add(bed);
    const stop = bed.stop.bind(bed);
    bed.stop = (fadeS: number) => {
      this.#beds.delete(bed);
      stop(fadeS);
    };
    if (this.#running) bed.start();
    return bed;
  }

  async loadBuffer(sound: string): Promise<AudioBuffer> {
    const buffer = await this.#resolver.assetBuffer(sound);
    if (buffer === null) throw new Error(`"${sound}" is not a loadable audio Asset`);
    return buffer;
  }

  emitCaption(cue: CaptionCue): void {
    this.#onCaption(cue);
  }

  stop(id: SoundId, fadeS?: number): void {
    this.#player.stop(id, fadeS);
  }
  stopAll(options: { readonly bus?: PlayBusName; readonly fadeS?: number } = {}): void {
    this.#player.stopAll(options.bus, options.fadeS);
  }
  isPlaying(id: SoundId): boolean {
    return this.#player.isPlaying(id);
  }
  voiceYaw(id: SoundId): number {
    return this.#player.voiceYaw(id);
  }
  setVolume(id: SoundId, volumeDb: number, fadeS?: number): void {
    this.#player.setVolume(id, volumeDb, fadeS);
  }
  setPitch(id: SoundId, pitch: number, fadeS?: number): void {
    this.#player.setPitch(id, pitch, fadeS);
  }
  preload(sounds: readonly SoundRef[]): Promise<void> {
    return this.#resolver.preload(sounds);
  }

  stats(): AudioRuntimeStats {
    return {
      ...this.#player.stats(),
      decoded: this.#decode.decoded,
      sfxVariants: this.#sources.cachedVariants,
      sfxWorklet: this.#sources.sfxWorklet,
      reverb: this.#sources.reverbName,
      snapshot: this.mixer.snapshot,
      music: this.music.stats(),
    };
  }

  setListenerPose(pose: ListenerPose): void {
    this.#listener.set(pose);
  }

  setQuality(level: AudioQualityLevel): void {
    this.#player.setCapacity(
      level === "low" ? Math.min(this.#maxVoices, MAX_VOICES_LOW) : this.#maxVoices,
    );
    this.#player.setPanningModel(level === "high" || level === "ultra" ? "HRTF" : "equalpower");
    this.music.setNoteSlots(level === "low" ? MUSIC_NOTE_SLOTS_LOW : MUSIC_NOTE_SLOTS);
  }

  setFeel(feel: ResolvedAudioFeel): void {
    this.#feel = feel;
    this.mixer.setFeel(feel);
    this.#listener.setStereoWidth(feel.stereoWidth);
  }

  applySettings(settings: AudioSettingsInput): void {
    this.mixer.applySettings(settings);
  }

  updateSources(world: World, sources: Query<"audioSource">): void {
    this.#sourceVoices.update(world, sources, this.#running);
  }

  updateFrame(world: World): void {
    this.#player.reap(this.context.currentTime);
    updateSpatialVoices(world, this.#player.slots, this.#listener);
    this.#sources.updateZones(world);
    this.music.update();
  }

  readMusicTime(target: MusicTime): void {
    this.music.readMusicTime(target);
  }

  nextMusicBeatAfter(afterS: number, out: TimelineBeat): boolean {
    return this.music.nextBeatAfter(afterS, out);
  }

  nextMusicBeat(out: TimelineBeat): boolean {
    return this.music.nextBeat(out);
  }

  musicHeardTime(): number {
    return this.music.heardTime();
  }

  handleImpacts(world: World, events: readonly ContactImpactEvent[], bodies: ImpactBodyInfo): void {
    this.#sources.handleImpacts(world, events, bodies);
  }

  dispose(): void {
    this.#unsubscribeClips();
    this.#sourceVoices.dispose();
    for (const bed of [...this.#beds]) bed.stop(0);
    this.#player.dispose();
    this.music.dispose();
    this.#sources.dispose();
    this.#resolver.dispose();
    this.#decode.clear();
    this.mixer.dispose();
  }

  #playSource(sound: string, options: PlayOptions, distances: SourceDistances): SoundId | null {
    const resolved = this.#resolver.resolve(sound, options, "audioSource.sound");
    if (resolved === null) return null;
    const request = resolved.request.spatial === null
      ? resolved
      : withDistances(resolved, { ...resolved.request.spatial, ...distances });
    return this.#player.play(request, resolved.buffer);
  }
}

/** A note renderer created on the first render, so a Game without scores never builds one. */
function lazyRenderer(create: () => NoteRenderer): NoteRenderer {
  let renderer: NoteRenderer | null = null;
  return {
    render: (preset, seed, variation, sampleRate) =>
      (renderer ??= create()).render(preset, seed, variation, sampleRate),
    pump: () => renderer?.pump(),
    dispose: () => renderer?.dispose(),
  };
}

/** Reports voice starts through one reused record (no allocation per voice). */
function voiceStartReporter(
  report: (voice: AudioVoiceStart) => void,
): (slot: VoiceSlot) => void {
  const record: MutableVoiceStart = {
    id: 0,
    key: "",
    bus: "sfx",
    volumeDb: 0,
    pitch: 1,
    entity: null,
    timeS: 0,
  };
  return (slot) => {
    const request = slot.request!;
    record.id = slot.id;
    record.key = request.key;
    record.bus = request.bus;
    record.volumeDb = slot.ownDb + slot.optionDb;
    record.pitch = slot.ownRate * slot.optionPitch;
    record.entity = slot.entity?.id ?? null;
    record.timeS = slot.startTime;
    report(record);
  };
}

/**
 * Creates the audio runtime on `context` (the unlocked `AudioContext`; any `BaseAudioContext` in
 * tests). The eager shell calls it through the `audio` Resource's `attach`.
 */
export function createAudioRuntime(
  context: BaseAudioContext,
  options: AudioRuntimeOptions = {},
): AudioRuntime {
  return new AudioRuntime(context, options);
}
