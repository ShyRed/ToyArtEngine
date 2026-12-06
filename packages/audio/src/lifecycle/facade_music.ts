/**
 * `game.audio.music` before and after the runtime (M14 contract §8, M15 contract §9.3): before the
 * runtime it keeps the latest music request, `intensity`, layer overrides, a pending section, the
 * defined scores, styles and instruments and the clock listeners, and hands all of them over when
 * the runtime arrives; afterwards every call delegates. When audio is unavailable every call is a
 * no-op, `prepare` resolves and `clock.running` stays false.
 *
 * @module
 */

import type { Logger } from "@toyart/core";
import type { MusicScore, MusicStyle, ToyInstrument } from "@toyart/procgen";
import type {
  MidiPlayOptions,
  MusicApi,
  MusicBeatEvent,
  MusicClockApi,
  MusicLayerInfo,
  MusicPlayOptions,
  MusicPrepareTarget,
  MusicScoreOptions,
  MusicSectionEvent,
  MusicStyleOptions,
} from "../audio_api.ts";
import { audioErrors } from "../audio_errors.ts";
import type { SoundRef } from "../audio_types.ts";
import type { AudioRuntimeHandle } from "../runtime/runtime_handle.ts";
import { parseSoundRef } from "../sound_ref.ts";
import { logCaught } from "../log_caught.ts";

/** The latest music request made before the runtime. */
type PendingMusic =
  | { readonly kind: "track"; readonly track: SoundRef; readonly options: MusicPlayOptions }
  | {
    readonly kind: "score";
    readonly score: MusicScore | string;
    readonly options: MusicScoreOptions;
  }
  | { readonly kind: "style"; readonly style?: string; readonly options: MusicStyleOptions }
  | {
    readonly kind: "midi";
    readonly midi: string | Uint8Array;
    readonly options: MidiPlayOptions;
  };

/** A clock listener added before the runtime. */
type PendingListener =
  | { readonly kind: "beat"; readonly listener: (event: MusicBeatEvent) => void }
  | { readonly kind: "section"; readonly listener: (event: MusicSectionEvent) => void };

/** What the facade's music reads. */
export interface FacadeMusicSetup {
  /** The runtime, null before it exists. */
  readonly runtime: () => AudioRuntimeHandle | null;
  /** Resolves with the runtime; rejects when audio is or becomes unavailable. */
  readonly arrived: Promise<AudioRuntimeHandle>;
  /** False when audio can never run. */
  readonly available: () => boolean;
  readonly log: Logger;
  /** `AudioOptions.musicStyles`, `musicInstruments` and `musicScores`. */
  readonly styles?: readonly MusicStyle[];
  readonly instruments?: readonly ToyInstrument[];
  readonly scores?: readonly MusicScore[];
}

/** `game.audio.music` of the facade. */
export class FacadeMusic implements MusicApi {
  readonly clock: MusicClockApi;
  readonly #setup: FacadeMusicSetup;
  readonly #styles = new Map<string, MusicStyle>();
  readonly #instruments = new Map<string, ToyInstrument>();
  readonly #scores = new Map<string, MusicScore>();
  readonly #overrides = new Map<string, boolean>();
  readonly #listeners = new Map<PendingListener, { unsubscribe: (() => void) | null }>();
  #pending: PendingMusic | null = null;
  #section: string | null = null;
  #intensity = 0;

  constructor(setup: FacadeMusicSetup) {
    this.#setup = setup;
    for (const style of setup.styles ?? []) this.#styles.set(style.name, style);
    for (const instrument of setup.instruments ?? []) {
      this.#instruments.set(instrument.name, instrument);
    }
    for (const score of setup.scores ?? []) this.#scores.set(score.name, score);
    this.clock = this.#clock();
  }

  play(track: SoundRef, options: MusicPlayOptions = {}): void {
    const runtime = this.#runtime();
    if (runtime) return runtime.music.play(track, options);
    if (parseSoundRef(track, "game.audio.music.play").kind !== "asset") {
      throw audioErrors.musicNotAnAsset({ ref: track });
    }
    this.#pending = { kind: "track", track, options };
  }

  stop(options?: { readonly fadeS?: number }): void {
    const runtime = this.#runtime();
    if (runtime) runtime.music.stop(options);
    else this.#pending = null;
  }

  playScore(score: MusicScore | string, options: MusicScoreOptions = {}): void {
    const runtime = this.#runtime();
    if (runtime) runtime.music.playScore(score, options);
    else this.#pending = { kind: "score", score, options };
  }

  playStyle(style?: string, options: MusicStyleOptions = {}): void {
    const runtime = this.#runtime();
    if (runtime) runtime.music.playStyle(style, options);
    else this.#pending = { kind: "style", style, options };
  }

  playMidi(midi: string | Uint8Array, options: MidiPlayOptions = {}): void {
    const runtime = this.#runtime();
    if (runtime) return runtime.music.playMidi(midi, options);
    if (typeof midi === "string" && !midi.startsWith("midi.")) {
      throw audioErrors.notAMidiAsset({ ref: midi });
    }
    this.#pending = { kind: "midi", midi, options };
  }

  /** Before the runtime, waits for it; resolves at once when audio is unavailable. */
  prepare(music: MusicPrepareTarget): Promise<void> {
    const runtime = this.#runtime();
    if (runtime) return runtime.music.prepare(music);
    if (!this.#setup.available()) return Promise.resolve();
    return this.#setup.arrived.then(
      (ready) => ready.music.prepare(music),
      () => {},
    );
  }

  defineScore(score: MusicScore): void {
    const runtime = this.#runtime();
    if (runtime) runtime.music.defineScore(score);
    else this.#scores.set(score.name, score);
  }

  defineStyle(style: MusicStyle): void {
    const runtime = this.#runtime();
    if (runtime) runtime.music.defineStyle(style);
    else this.#styles.set(style.name, style);
  }

  defineInstrument(instrument: ToyInstrument): void {
    const runtime = this.#runtime();
    if (runtime) runtime.music.defineInstrument(instrument);
    else this.#instruments.set(instrument.name, instrument);
  }

  get intensity(): number {
    return this.#runtime()?.music.intensity ?? this.#intensity;
  }

  set intensity(value: number) {
    const runtime = this.#runtime();
    if (runtime) runtime.music.intensity = value;
    else this.#intensity = value > 1 ? 1 : value > 0 ? value : 0;
  }

  setSection(name: string): void {
    const runtime = this.#runtime();
    if (runtime) runtime.music.setSection(name);
    else this.#section = name;
  }

  setLayer(name: string, on: boolean | null): void {
    const runtime = this.#runtime();
    if (runtime) runtime.music.setLayer(name, on);
    else if (on === null) this.#overrides.delete(name);
    else this.#overrides.set(name, on);
  }

  layers(): readonly MusicLayerInfo[] {
    return this.#runtime()?.music.layers() ?? [];
  }

  get track(): SoundRef | null {
    const runtime = this.#runtime();
    if (runtime) return runtime.music.track;
    return this.#pending?.kind === "track" ? this.#pending.track : null;
  }

  get playing(): boolean {
    return this.#runtime()?.music.playing ?? false;
  }

  get positionS(): number {
    return this.#runtime()?.music.positionS ?? NaN;
  }

  get section(): string | null {
    return this.#runtime()?.music.section ?? null;
  }

  get score(): string | null {
    return this.#runtime()?.music.score ?? null;
  }

  /**
   * Hands everything kept to the runtime: definitions first (invalid ones are logged), then
   * intensity, overrides, the request, the pending section and the clock listeners.
   */
  attach(runtime: AudioRuntimeHandle): void {
    const music = runtime.music;
    for (const instrument of this.#instruments.values()) {
      this.#safely(() => music.defineInstrument(instrument));
    }
    for (const style of this.#styles.values()) this.#safely(() => music.defineStyle(style));
    for (const score of this.#scores.values()) this.#safely(() => music.defineScore(score));
    this.#instruments.clear();
    this.#styles.clear();
    this.#scores.clear();
    music.intensity = this.#intensity;
    for (const [name, on] of this.#overrides) music.setLayer(name, on);
    this.#overrides.clear();
    const pending = this.#pending;
    this.#pending = null;
    if (pending !== null) this.#safely(() => replay(music, pending));
    if (this.#section !== null) music.setSection(this.#section);
    this.#section = null;
    for (const [entry, handle] of this.#listeners) {
      handle.unsubscribe = entry.kind === "beat"
        ? music.clock.onBeat(entry.listener)
        : music.clock.onSection(entry.listener);
    }
    this.#listeners.clear();
  }

  #runtime(): AudioRuntimeHandle | null {
    return this.#setup.runtime();
  }

  #safely(action: () => void): void {
    try {
      action();
    } catch (error) {
      logCaught(this.#setup.log, error);
    }
  }

  #subscribe(entry: PendingListener): () => void {
    const runtime = this.#runtime();
    if (runtime) {
      return entry.kind === "beat"
        ? runtime.music.clock.onBeat(entry.listener)
        : runtime.music.clock.onSection(entry.listener);
    }
    const handle: { unsubscribe: (() => void) | null } = { unsubscribe: null };
    if (this.#setup.available()) this.#listeners.set(entry, handle);
    return () => {
      this.#listeners.delete(entry);
      handle.unsubscribe?.();
      handle.unsubscribe = null;
    };
  }

  #clock(): MusicClockApi {
    const runtime = () => this.#runtime();
    return {
      get running() {
        return runtime()?.music.clock.running ?? false;
      },
      get bpm() {
        return runtime()?.music.clock.bpm ?? 0;
      },
      get beatsPerBar() {
        return runtime()?.music.clock.beatsPerBar ?? 4;
      },
      get beat() {
        return runtime()?.music.clock.beat ?? NaN;
      },
      timeOfBeat: (beat) => runtime()?.music.clock.timeOfBeat(beat) ?? NaN,
      onBeat: (listener) => this.#subscribe({ kind: "beat", listener }),
      onSection: (listener) => this.#subscribe({ kind: "section", listener }),
    };
  }
}

/** Plays a kept request on the runtime's music. */
function replay(music: MusicApi, pending: PendingMusic): void {
  switch (pending.kind) {
    case "track":
      return music.play(pending.track, pending.options);
    case "score":
      return music.playScore(pending.score, pending.options);
    case "style":
      return music.playStyle(pending.style, pending.options);
    case "midi":
      return music.playMidi(pending.midi, pending.options);
  }
}
