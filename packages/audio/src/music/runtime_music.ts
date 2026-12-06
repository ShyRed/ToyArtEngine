/**
 * The runtime's music object `RuntimeMusic` (M15 contract §9, §9.3, §15.3): `game.audio.music`
 * once the runtime exists. It composes the M14 track player and the conductor, each on its own
 * source gain into the music Bus, resolves and prepares score requests (notes rendered, stems
 * decoded, MIDI parsed) before they start, keeps the music timeline behind the Music Clock and
 * drives Music Zones through {@link RuntimeMusic.zoneTarget}.
 *
 * @module
 */

import type { Logger } from "@toyart/core";
import { onClipDisposed } from "../assets/audio_loader.ts";
import type { MusicScore, MusicStyle, ToyInstrument } from "@toyart/procgen";
import type {
  MidiPlayOptions,
  MusicApi,
  MusicClockApi,
  MusicLayerInfo,
  MusicPlayOptions,
  MusicPrepareTarget,
  MusicScoreOptions,
  MusicStyleOptions,
} from "../audio_api.ts";
import { MUSIC_NOTE_SLOTS } from "../audio_constants.ts";
import { audioErrors } from "../audio_errors.ts";
import { audioRuntimeErrors } from "../audio_runtime_errors.ts";
import type { MusicStats, SoundRef } from "../audio_types.ts";
import type { AudioClipSource } from "../runtime/runtime_handle.ts";
import type { MusicZoneTarget, ResolvedAudioFeel } from "../runtime/runtime_types.ts";
import type { SoundResolver } from "../runtime/sound_resolver.ts";
import { parseSoundRef } from "../sound_ref.ts";
import { BeatDispatcher } from "./beat_dispatcher.ts";
import { Conductor, type MusicControls } from "./conductor.ts";
import { HeardClock } from "./heard_time.ts";
import { type MidiParsers, MidiScores } from "./midi_scores.ts";
import { MusicLibrary, type ProcgenMusicLoader } from "./music_library.ts";
import { MusicPlayer } from "./music_player.ts";
import { MusicRequestRunner } from "./music_request_runner.ts";
import { type MusicRequest, ScoreResolver } from "./music_requests.ts";
import {
  type MusicChangeRecord,
  MusicCounters,
  type MusicNoteRecord,
  musicStats,
} from "./music_stats.ts";
import type { MusicTime } from "./music_time.ts";
import { type MusicTimeInput, writeMusicTime } from "./music_time_writer.ts";
import { type HeardMusic, MusicTimeline, type TimelineBeat } from "./music_timeline.ts";
import { GLOBAL_MUSIC_TIMERS, type MusicTimers } from "./music_timers.ts";
import { NoteBank, type NoteRenderer } from "./note_bank.ts";
import { NoteSlots } from "./note_slots.ts";
import { ScoreStarts } from "./score_starts.ts";
import { StemBank } from "./stem_bank.ts";
import { clampIntensity, createClockView, createZoneTarget, feelStyle } from "./music_views.ts";

/** Test seams of the music runtime (all optional). */
export interface MusicRuntimeSeams {
  /** Loads `@toyart/procgen/music` (default: a dynamic import). */
  readonly loadProcgenMusic?: ProcgenMusicLoader;
  /** Renders Pitch Zones (default: the runtime's `SfxRenderer`). */
  readonly noteRenderer?: NoteRenderer;
  /** Beat timers and the scheduler interval (default: the global timers). */
  readonly timers?: MusicTimers;
  /** `performance.now()` for the heard time (default: the global one). */
  readonly performanceNow?: () => number;
  /** The MIDI parser and converter (default: `parseMidi` and `midiToScore` of `src/midi`). */
  readonly midi?: MidiParsers;
}

/** What the runtime gives its music object. */
export interface RuntimeMusicOptions {
  readonly context: BaseAudioContext;
  /** The music Bus input. */
  readonly musicInput: AudioNode;
  /** Decodes `audio` Assets (tracks and stems). */
  readonly resolver: SoundResolver;
  /** Source of `midi` Assets. */
  readonly clips: AudioClipSource | null;
  readonly log: Logger;
  /** The resolved Audio Feel (its `musicStyle` is the default style). */
  feel(): ResolvedAudioFeel;
  /** The note renderer (seams win). */
  readonly renderer: NoteRenderer;
  /** The MIDI parser and converter (seams win). */
  readonly midi: MidiParsers;
  readonly seams?: MusicRuntimeSeams;
  /** Receives every scheduled note (a reused record). */
  readonly onNote?: (record: MusicNoteRecord) => void;
  /** Receives every layer change and section switch (a reused record). */
  readonly onChange?: (record: MusicChangeRecord) => void;
}

/** `game.audio.music` of the runtime. */
export class RuntimeMusic implements MusicApi {
  /** What Music Zones drive: the same calls, without changing the Game's remembered request. */
  readonly zoneTarget: MusicZoneTarget;
  /** The Music Clock at the heard time. */
  readonly clock: MusicClockApi;
  readonly #context: BaseAudioContext;
  readonly #log: Logger;
  readonly #renderer: NoteRenderer;
  readonly #player: MusicPlayer;
  readonly #conductor: Conductor;
  readonly #bank: NoteBank;
  readonly #slots: NoteSlots;
  readonly #library: MusicLibrary;
  readonly #stems: StemBank;
  readonly #requests: MusicRequestRunner;
  readonly #unsubscribeClips: () => void;
  readonly #timeline = new MusicTimeline();
  readonly #heard: HeardClock;
  readonly #dispatcher: BeatDispatcher;
  readonly #starts: ScoreStarts;
  readonly #controls: MusicControls = { intensity: 0, overrides: new Map() };
  readonly #counters = new MusicCounters();
  readonly #timeInput: MusicTimeInput = { heardS: 0.5, intensity: 0.5 };
  readonly #heardMusic: HeardMusic = { clock: null, run: null };
  #gameRequest: MusicRequest | null = null;

  constructor(options: RuntimeMusicOptions) {
    const { context, log } = options;
    const seams = options.seams ?? {};
    this.#context = context;
    this.#log = log;
    const trackInput = context.createGain();
    const scoreInput = context.createGain();
    trackInput.connect(options.musicInput);
    scoreInput.connect(options.musicInput);
    const library = new MusicLibrary(log, seams.loadProcgenMusic);
    this.#library = library;
    this.#renderer = seams.noteRenderer ?? options.renderer;
    this.#bank = new NoteBank({
      renderer: this.#renderer,
      log,
      instrument: (name) => library.instrument(name),
      drumPiece: (key) => library.drumPiece(key),
    });
    this.#slots = new NoteSlots(context, MUSIC_NOTE_SLOTS);
    const stems = new StemBank(context, options.resolver, log);
    this.#stems = stems;
    // A disposed `audio` Asset is forgotten; a reloaded stem decodes again.
    this.#unsubscribeClips = onClipDisposed((clip) => stems.drop(clip.id));
    this.#conductor = new Conductor({
      context,
      output: scoreInput,
      voice: (instrument, note, out) => this.#bank.voice(instrument, note, out),
      slots: this.#slots,
      controls: this.#controls,
      counters: this.#counters,
      stemBuffer: (id, sectionS, section) => stems.buffer(id, sectionS, section),
      onNote: options.onNote,
      onChange: options.onChange,
    });
    this.#player = new MusicPlayer(context, trackInput, options.resolver);
    const resolver = new ScoreResolver({
      library,
      midi: new MidiScores(options.clips, log, seams.midi ?? options.midi),
      log,
      feelStyle: () => feelStyle(options.feel()),
      currentScore: () => this.#conductor.current?.score ?? null,
    });
    this.#heard = new HeardClock(context, seams.performanceNow);
    const timers = seams.timers ?? GLOBAL_MUSIC_TIMERS;
    const starts = new ScoreStarts({
      context,
      conductor: this.#conductor,
      player: this.#player,
      bank: this.#bank,
      stems,
      timeline: this.#timeline,
      controls: this.#controls,
      timers,
      log,
      refresh: () => this.#dispatcher.refresh(),
    });
    this.#starts = starts;
    this.#requests = new MusicRequestRunner({
      resolver,
      starts,
      conductor: this.#conductor,
      player: this.#player,
      bank: this.#bank,
      log,
    });
    const timeline = this.#timeline;
    this.#dispatcher = new BeatDispatcher(
      {
        nextBeatAfter: (afterS, out) => timeline.nextBeatAfter(afterS, out),
        get running() {
          return starts.running;
        },
      },
      this.#heard,
      timers,
      log,
    );
    this.#player.setHandover(starts.handover());
    const heard = this.#heard;
    this.clock = createClockView({
      heard,
      timeline,
      running: () => starts.running,
      dispatcher: () => this.#dispatcher,
    });
    const controls = this.#controls;
    this.zoneTarget = createZoneTarget({
      perform: (request) => this.#requests.perform(request),
      gameRequest: () => this.#gameRequest,
      get intensity() {
        return controls.intensity;
      },
      set intensity(value: number) {
        controls.intensity = clampIntensity(value);
      },
    });
  }

  // --- Tracks (M14) ---

  play(track: SoundRef, options: MusicPlayOptions = {}): void {
    if (parseSoundRef(track, "game.audio.music.play").kind !== "asset") {
      throw audioErrors.musicNotAnAsset({ ref: track });
    }
    this.#remember({ kind: "track", track, options });
  }

  stop(options: { readonly fadeS?: number } = {}): void {
    this.#remember({ kind: "stop", options });
  }

  get track(): SoundRef | null {
    return this.#player.track;
  }

  get playing(): boolean {
    return this.#conductor.current !== null || this.#player.playing;
  }

  get positionS(): number {
    const run = this.#conductor.current;
    if (run === null) return this.#player.positionS;
    return Math.max(0, this.#context.currentTime - run.startS);
  }

  // --- Scores (M15) ---

  playScore(score: MusicScore | string, options: MusicScoreOptions = {}): void {
    this.#remember({ kind: "score", score, options });
  }

  playStyle(style?: string, options: MusicStyleOptions = {}): void {
    this.#remember({ kind: "style", style, options });
  }

  playMidi(midi: string | Uint8Array, options: MidiPlayOptions = {}): void {
    if (typeof midi === "string" && !midi.startsWith("midi.")) {
      throw audioErrors.notAMidiAsset({ ref: midi });
    }
    this.#remember({ kind: "midi", midi, options });
  }

  prepare(music: MusicPrepareTarget): Promise<void> {
    return this.#requests.prepare(music);
  }

  defineScore(score: MusicScore): void {
    this.#library.defineScore(score);
  }

  defineStyle(style: MusicStyle): void {
    this.#library.defineStyle(style);
  }

  defineInstrument(instrument: ToyInstrument): void {
    this.#library.defineInstrument(instrument);
    this.#requests.instrumentRedefined(instrument.name);
  }

  get intensity(): number {
    return this.#controls.intensity;
  }

  set intensity(value: number) {
    this.#controls.intensity = clampIntensity(value);
  }

  setSection(name: string): void {
    const result = this.#conductor.setSection(name);
    if (result === "unknown") {
      this.#log.error(audioRuntimeErrors.unknownMusic({
        kind: "Music Section",
        name,
        candidates: this.#conductor.current!.score.sections.map((section) => section.name),
      }));
    } else if (result === "none") this.#starts.pendingSection = name;
    else if (result === "scheduled") this.#dispatcher.refresh();
  }

  get section(): string | null {
    return this.#timeline.sectionAt(this.#heard.heardTime());
  }

  setLayer(name: string, on: boolean | null): void {
    if (on === null) this.#controls.overrides.delete(name);
    else this.#controls.overrides.set(name, on);
  }

  layers(): readonly MusicLayerInfo[] {
    const run = this.#conductor.current;
    if (run === null) return [];
    return run.score.layers.map((spec, i) => ({
      name: spec.name,
      active: run.plan.states[i].active,
      override: this.#controls.overrides.get(spec.name) ?? null,
      threshold: spec.threshold,
    }));
  }

  get score(): string | null {
    return this.#conductor.current?.score.name ?? null;
  }

  // --- Runtime glue ---

  /** The lifecycle reports whether the context runs: starts waiting scores, timers and beats. */
  setRunning(running: boolean): void {
    this.#player.setRunning(running);
    this.#starts.setRunning(running);
  }

  /** Per Frame (`audio.frame`): one fallback render, a scheduler pass, the track clock. */
  update(): void {
    this.#renderer.pump();
    this.#starts.update();
  }

  /** Writes the `musicTime` snapshot at the heard time (the engine's `audio.musicTime` System). */
  readMusicTime(target: MusicTime): void {
    // The heard time travels in fields, never as a fractional argument or return value (PERF-05).
    const input = this.#timeInput;
    const heard = this.#heardMusic;
    this.#heard.writeHeardTime(input);
    input.intensity = this.#controls.intensity;
    if (this.#starts.running) this.#timeline.readHeard(input, heard);
    else heard.clock = null;
    writeMusicTime(target, heard.clock, null, input);
    // The section from the snapshot's whole bar (a small integer), not from the time again.
    const run = heard.run;
    if (heard.clock !== null && run !== null && input.heardS >= run.startS) {
      target.section = run.sectionNameAtBar(target.bar);
    }
  }

  /** Writes the first beat heard strictly after audio time `afterS` into `out`; false when none. */
  nextBeatAfter(afterS: number, out: TimelineBeat): boolean {
    return this.#timeline.nextBeatAfter(afterS, out);
  }

  /** Writes the first beat heard strictly after `out.atS` into `out`; false (unchanged) when none. */
  nextBeat(out: TimelineBeat): boolean {
    return this.#timeline.nextBeat(out);
  }

  /** The heard time, s (the audio-clock time of the sample leaving the output now). */
  heardTime(): number {
    return this.#heard.heardTime();
  }

  /** Note slots: 16 on Quality `low`, else 32. */
  setNoteSlots(count: number): void {
    this.#slots.setCount(count);
  }

  /** `AudioStats.music`. */
  stats(): MusicStats {
    const run = this.#conductor.current;
    return musicStats({
      source: run !== null ? "score" : this.#player.playing ? "track" : "none",
      score: run?.score.name ?? null,
      section: this.section,
      intensity: this.#controls.intensity,
      notes: this.#slots.sounding(this.#context.currentTime),
      stolen: this.#slots.stolen,
      bankBuffers: this.#bank.count,
    }, this.#counters);
  }

  /** Stops the music, clears the timers and disconnects the graph. */
  dispose(): void {
    this.#requests.cancel();
    this.#unsubscribeClips();
    this.#starts.dispose();
    this.#dispatcher.dispose();
    this.#conductor.dispose();
    this.#player.dispose();
    this.#slots.dispose();
    this.#renderer.dispose();
    this.#bank.dispose();
    this.#stems.dispose();
  }

  /** Performs a Game request and remembers it (Music Zones replay it on `resumeGameMusic`). */
  #remember(request: MusicRequest): void {
    this.#requests.perform(request);
    this.#gameRequest = request;
  }
}
