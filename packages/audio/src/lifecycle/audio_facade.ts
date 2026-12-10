/**
 * The facade `game.audio` and the `audio` Resource (M14 contract §6.1, §16.2, ADR 0092): exists
 * before the lazy runtime and works when audio is unavailable. Before the runtime, one-shots
 * return 0, loops get a pending SoundId and start at the unlock, mixer settings, music, Game SFX
 * Presets and the engine glue's inputs are kept and applied when it arrives.
 *
 * @module
 */

import { getLogger, type Logger, type WorkQueues, type World } from "@toyart/core";
import {
  EMPTY_MUSIC_STATS,
  MAX_VOICES,
  MAX_VOICES_LIMIT,
  PENDING_SOUND_SLOT,
} from "../audio_constants.ts";
import type { AudioApi, AudioOptions } from "../audio_api.ts";
import { audioErrors } from "../audio_errors.ts";
import {
  type AudioState,
  type AudioStats,
  BUS_NAMES,
  type CaptionCue,
  type ListenerPose,
  type PlayBusName,
  type PlayOptions,
  type SoundId,
  type SoundRef,
} from "../audio_types.ts";
import type {
  AudioClipSource,
  AudioQualityLevel,
  AudioRuntimeFactory,
  AudioRuntimeHandle,
  AudioSettingsInput,
  AudioVoiceStart,
} from "../runtime/runtime_handle.ts";
import type {
  ContactImpactEvent,
  ImpactBodyInfo,
  ResolvedAudioFeel,
} from "../runtime/runtime_types.ts";
import type { MusicChangeRecord, MusicNoteRecord } from "../music/music_stats.ts";
import { parseSoundRef } from "../sound_ref.ts";
import { makeSoundId, nextGeneration, soundIdSlot } from "../voices/sound_ids.ts";
import { AudioLifecycle } from "./audio_lifecycle.ts";
import { FacadeMixer } from "./facade_mixer.ts";
import { FacadeMusic } from "./facade_music.ts";
import { FacadeSfx, FacadeSynth } from "./facade_parts.ts";

/** The `audio` Resource: `game.audio` plus the runtime seam and the engine glue's inputs. */
export interface AudioResource extends AudioApi {
  /** False when audio can never run (headless, `audio: false`, no Web Audio). */
  readonly available: boolean;
  /** The runtime once created (after the module arrived and the first gesture). */
  readonly runtime: AudioRuntimeHandle | null;
  /** Hands over the loaded `@toyart/audio/runtime` module (see `runtime_handle.ts`). */
  attach(module: AudioRuntimeFactory): void;
  /**
   * The runtime module could not be loaded: audio becomes unavailable for `reason` (`state`
   * `"unavailable"`, `ready` and pending `preload()` calls resolve, pending `sfx.render()` calls
   * reject with TAE9801, pending loops are dropped and the next `play()` warns TAE9801 once).
   * No-op after {@link attach}.
   */
  fail(reason: string): void;
  /** Engine glue: the Listener pose of this Frame (kept until the runtime exists). */
  setListenerPose(pose: ListenerPose): void;
  /** Engine glue: the renderer's Quality level. */
  setQuality(level: AudioQualityLevel): void;
  /** Engine glue: the resolved Audio Feel. */
  setFeel(feel: ResolvedAudioFeel): void;
  /** Engine glue: settings v2 `audio` (volumes, mono). */
  applySettings(settings: AudioSettingsInput): void;
  /**
   * Calls `listener` at every voice start (automation's recent plays). The record is reused by the
   * runtime: copy what you keep. Returns the unsubscribe function.
   */
  onVoiceStart(listener: (voice: AudioVoiceStart) => void): () => void;
  /**
   * Calls `listener` for every scheduled score note and every layer change or section switch
   * (automation's `recentNotes()` and `changes()`, M15 §11.3). Records are reused: copy what you
   * keep. Returns the unsubscribe function.
   */
  onMusicRecord(listeners: MusicRecordListeners): () => void;
  /** Engine glue (postTick): `contactImpact` events; ignored before the runtime. */
  handleImpacts(world: World, events: readonly ContactImpactEvent[], bodies: ImpactBodyInfo): void;
  /** Disposes the runtime, removes the lifecycle listeners and closes the context. */
  dispose(): void;
}

/** The listeners of {@link AudioResource.onMusicRecord}. */
export interface MusicRecordListeners {
  readonly note?: (record: MusicNoteRecord) => void;
  readonly change?: (record: MusicChangeRecord) => void;
}

/** A loop requested before the runtime. */
interface PendingLoop {
  readonly sound: SoundRef;
  readonly options: PlayOptions;
}

/** Options of the facade beyond {@link AudioOptions}. */
export interface AudioFacadeSetup {
  /** Why audio is unavailable, when it is (logged with TAE9801 on the first play). */
  readonly unavailableReason: string;
  /** Source of `audio` Assets, read when the runtime is created. */
  readonly clips: () => AudioClipSource | null;
  readonly log?: Logger;
  /** Since M24 (§3.4): the registry the runtime's `sfx-renders` queue joins when it loads. */
  readonly work?: WorkQueues;
}

/** The facade behind `game.audio`. */
export class AudioFacade implements AudioResource {
  readonly #lifecycle: AudioLifecycle;
  readonly #options: AudioOptions;
  readonly #setup: AudioFacadeSetup;
  readonly #log: Logger;
  readonly mixer: FacadeMixer;
  readonly music: FacadeMusic;
  readonly sfx: FacadeSfx;
  readonly synth: FacadeSynth;
  readonly ready: Promise<void>;
  readonly #captionListeners = new Set<(cue: CaptionCue) => void>();
  readonly #voiceListeners = new Set<(voice: AudioVoiceStart) => void>();
  readonly #musicListeners = new Set<MusicRecordListeners>();
  readonly #pendingLoops = new Map<SoundId, PendingLoop>();
  readonly #pendingIds = new Map<SoundId, SoundId>();
  readonly #pendingPreload: SoundRef[] = [];
  #resolveReady!: () => void;
  #resolveArrived!: (runtime: AudioRuntimeHandle) => void;
  #rejectArrived!: (error: Error) => void;
  #factory: AudioRuntimeFactory | null = null;
  #runtime: AudioRuntimeHandle | null = null;
  #pendingGeneration = 0;
  #pose: ListenerPose | null = null;
  #quality: AudioQualityLevel | null = null;
  #feel: ResolvedAudioFeel | null = null;
  #warnedUnavailable = false;
  #disposed = false;
  /** Unregisters the runtime's `sfx-renders` Work Queue (M24 §3.4). */
  #unregisterWork: () => void = () => {};
  #unavailableReason: string;

  constructor(lifecycle: AudioLifecycle, options: AudioOptions, setup: AudioFacadeSetup) {
    this.#lifecycle = lifecycle;
    this.#options = options;
    this.#setup = setup;
    this.#log = setup.log ?? getLogger("audio");
    this.#unavailableReason = setup.unavailableReason;
    this.ready = new Promise((resolve) => this.#resolveReady = resolve);
    const arrived = new Promise<AudioRuntimeHandle>((resolve, reject) => {
      this.#resolveArrived = resolve;
      this.#rejectArrived = reject;
    });
    // `sfx.render()` callers handle the rejection; no caller means nothing is unhandled.
    arrived.catch(() => {});
    const runtime = () => this.#runtime;
    this.mixer = new FacadeMixer(options.ducking, options.snapshots, this.#log);
    this.music = new FacadeMusic({
      runtime,
      arrived,
      available: () => this.#lifecycle.available,
      log: this.#log,
      styles: options.musicStyles,
      instruments: options.musicInstruments,
      scores: options.musicScores,
    });
    this.sfx = new FacadeSfx(runtime, arrived, options.sfxPresets ?? []);
    this.synth = new FacadeSynth(runtime);
    if (!lifecycle.available) {
      this.#resolveReady();
      this.#rejectArrived(audioErrors.audioUnavailable({ reason: this.#unavailableReason }));
    }
    lifecycle.onStateChange((state) => this.#runtime?.setRunning(state === "running"));
    lifecycle.onContext(() => this.#createRuntime());
  }

  get available(): boolean {
    return this.#lifecycle.available;
  }
  get state(): AudioState {
    return this.#lifecycle.state;
  }
  get runtime(): AudioRuntimeHandle | null {
    return this.#runtime;
  }

  /** Installs the gesture and visibility listeners (the Plugin's setup). */
  startLifecycle(): void {
    this.#lifecycle.start();
  }

  onStateChange(listener: (state: AudioState) => void): () => void {
    return this.#lifecycle.onStateChange(listener);
  }

  attach(module: AudioRuntimeFactory): void {
    if (this.#disposed || this.#factory !== null || !this.available) return;
    this.#factory = module;
    this.#resolveReady();
    this.#createRuntime();
  }

  fail(reason: string): void {
    if (this.#factory !== null || !this.available) return;
    this.#unavailableReason = reason;
    this.#lifecycle.fail();
    this.#pendingLoops.clear();
    this.#pendingPreload.length = 0;
    this.#resolveReady();
    this.#rejectArrived(audioErrors.audioUnavailable({ reason }));
  }

  play(sound: SoundRef, options: PlayOptions = {}): SoundId {
    if (!this.available) {
      if (!this.#warnedUnavailable) {
        this.#warnedUnavailable = true;
        this.#log.warn(audioErrors.audioUnavailable({ reason: this.#unavailableReason }));
      }
      return 0;
    }
    if (this.#runtime) return this.#runtime.play(sound, options);
    parseSoundRef(sound, "game.audio.play");
    if (options.loop !== true) return 0;
    this.#pendingGeneration = nextGeneration(this.#pendingGeneration);
    const id = makeSoundId(PENDING_SOUND_SLOT, this.#pendingGeneration);
    this.#pendingLoops.set(id, { sound, options });
    return id;
  }

  stop(id: SoundId, fadeS?: number): void {
    if (this.#pendingLoops.delete(id)) return;
    this.#runtime?.stop(this.#real(id), fadeS);
  }

  stopAll(options?: { readonly bus?: PlayBusName; readonly fadeS?: number }): void {
    for (const [id, loop] of this.#pendingLoops) {
      if (options?.bus === undefined || loop.options.bus === options.bus) {
        this.#pendingLoops.delete(id);
      }
    }
    this.#runtime?.stopAll(options);
  }

  isPlaying(id: SoundId): boolean {
    if (this.#pendingLoops.has(id)) return true;
    return this.#runtime?.isPlaying(this.#real(id)) ?? false;
  }

  setVolume(id: SoundId, volumeDb: number, fadeS?: number): void {
    const pending = this.#pendingLoops.get(id);
    if (pending) {
      this.#pendingLoops.set(id, { ...pending, options: { ...pending.options, volumeDb } });
    } else this.#runtime?.setVolume(this.#real(id), volumeDb, fadeS);
  }

  setPitch(id: SoundId, pitch: number, fadeS?: number): void {
    const pending = this.#pendingLoops.get(id);
    if (pending) this.#pendingLoops.set(id, { ...pending, options: { ...pending.options, pitch } });
    else this.#runtime?.setPitch(this.#real(id), pitch, fadeS);
  }

  /**
   * Before the runtime exists, resolves once the runtime module has loaded and remembers the
   * sounds; they load and render when the runtime is created (the Audio Unlock).
   */
  preload(sounds: readonly SoundRef[]): Promise<void> {
    if (!this.available) return Promise.resolve();
    for (const sound of sounds) parseSoundRef(sound, "game.audio.preload");
    if (this.#runtime) return this.#runtime.preload(sounds);
    this.#pendingPreload.push(...sounds);
    return this.ready;
  }

  onCaption(listener: (cue: CaptionCue) => void): () => void {
    this.#captionListeners.add(listener);
    return () => this.#captionListeners.delete(listener);
  }

  onVoiceStart(listener: (voice: AudioVoiceStart) => void): () => void {
    this.#voiceListeners.add(listener);
    return () => this.#voiceListeners.delete(listener);
  }

  onMusicRecord(listeners: MusicRecordListeners): () => void {
    this.#musicListeners.add(listeners);
    return () => this.#musicListeners.delete(listeners);
  }

  stats(): AudioStats {
    const state = this.state;
    if (this.#runtime) return { state, ...this.#runtime.stats() };
    return {
      state,
      voices: 0,
      maxVoices: this.#maxVoices(),
      stolen: 0,
      refused: 0,
      dropped: 0,
      decoded: 0,
      sfxVariants: 0,
      sfxWorklet: false,
      reverb: "feel",
      snapshot: this.mixer.snapshot,
      music: { ...EMPTY_MUSIC_STATS, intensity: this.music.intensity },
    };
  }

  setListenerPose(pose: ListenerPose): void {
    if (this.#runtime) this.#runtime.setListenerPose(pose);
    else this.#pose = { position: { ...pose.position }, forward: { ...pose.forward } };
  }

  setQuality(level: AudioQualityLevel): void {
    this.#quality = level;
    this.#runtime?.setQuality(level);
  }

  setFeel(feel: ResolvedAudioFeel): void {
    this.#feel = feel;
    this.mixer.storeFeel(feel);
    this.#runtime?.setFeel(feel);
  }

  applySettings(settings: AudioSettingsInput): void {
    const volumes = settings.volumes ?? {};
    for (const name of BUS_NAMES) {
      const volume = volumes[name];
      if (volume !== undefined && Number.isFinite(volume)) {
        this.mixer.storeSettingsVolume(name, volume);
      }
    }
    if (settings.mono !== undefined) this.mixer.mono = settings.mono;
    this.#runtime?.applySettings({ volumes: settings.volumes });
  }

  handleImpacts(world: World, events: readonly ContactImpactEvent[], bodies: ImpactBodyInfo): void {
    this.#runtime?.handleImpacts(world, events, bodies);
  }

  /**
   * Disposes the runtime, then the lifecycle (which closes the context). Later `attach` calls and
   * queued loops or preloads are dropped, so nothing is built on the closed context.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#unregisterWork();
    this.#runtime?.dispose();
    this.#runtime = null;
    this.#lifecycle.dispose();
    this.#pendingLoops.clear();
    this.#pendingIds.clear();
    this.#pendingPreload.length = 0;
    this.#captionListeners.clear();
    this.#voiceListeners.clear();
    this.#musicListeners.clear();
  }

  #maxVoices(): number {
    const value = this.#options.maxVoices;
    if (value === undefined) return MAX_VOICES;
    if (!Number.isInteger(value) || value < 1 || value > MAX_VOICES_LIMIT) {
      return MAX_VOICES;
    }
    return value;
  }

  #real(id: SoundId): SoundId {
    return soundIdSlot(id) === PENDING_SOUND_SLOT ? this.#pendingIds.get(id) ?? 0 : id;
  }

  #emitCaption(cue: CaptionCue): void {
    for (const listener of [...this.#captionListeners]) listener(cue);
  }

  /** Creates the runtime once both the module and the context exist, then hands everything over. */
  #createRuntime(): void {
    const context = this.#lifecycle.context;
    if (this.#disposed || this.#runtime !== null || this.#factory === null || context === null) {
      return;
    }
    const runtime = this.#factory.createAudioRuntime(context, {
      maxVoices: this.#maxVoices(),
      ducking: this.mixer.ducking,
      snapshots: this.mixer.optionSnapshots,
      sfxPresets: this.sfx.presets(),
      synthWorklet: this.#options.synthWorklet ?? true,
      clips: this.#setup.clips(),
      log: this.#log,
      onCaption: (cue) => this.#emitCaption(cue),
      onVoiceStart: (voice) => {
        if (this.#voiceListeners.size === 0) return;
        for (const listener of this.#voiceListeners) listener(voice);
      },
      onMusicNote: (record) => {
        if (this.#musicListeners.size === 0) return;
        for (const listeners of this.#musicListeners) listeners.note?.(record);
      },
      onMusicChange: (record) => {
        if (this.#musicListeners.size === 0) return;
        for (const listeners of this.#musicListeners) listeners.change?.(record);
      },
    });
    this.#runtime = runtime;
    if (runtime.sfxRenders !== undefined && this.#setup.work !== undefined) {
      this.#unregisterWork = this.#setup.work.register(runtime.sfxRenders);
    }
    this.mixer.attach(runtime.mixer);
    runtime.applySettings({ volumes: this.mixer.settingsVolumes() });
    if (this.#feel) runtime.setFeel(this.#feel);
    if (this.#quality) runtime.setQuality(this.#quality);
    if (this.#pose) runtime.setListenerPose(this.#pose);
    for (const [pendingId, loop] of this.#pendingLoops) {
      this.#pendingIds.set(pendingId, runtime.play(loop.sound, loop.options));
    }
    this.#pendingLoops.clear();
    this.music.attach(runtime);
    if (this.#pendingPreload.length > 0) {
      runtime.preload(this.#pendingPreload.splice(0)).catch((error) =>
        this.#log.warn(String(error))
      );
    }
    this.#resolveArrived(runtime);
    this.#lifecycle.setRuntimeReady();
    runtime.setRunning(this.#lifecycle.state === "running");
  }
}
