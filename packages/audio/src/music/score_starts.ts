/**
 * Starting and stopping scores (M15 contract §9.2, §9.3): a prepared score starts on the current
 * music's `sync` boundary (or `MUSIC_START_DELAY_S` from now when nothing plays), waits for the
 * unlock while the context does not run, crossfades from a track or another score, and continues
 * the clock when it is a new song of the style already playing. Also owns the scheduler interval
 * and the track side of the handover.
 *
 * @module
 */

import type { Logger } from "@toyart/core";
import type { MusicScore } from "@toyart/procgen";
import type { MusicScoreOptions } from "../audio_api.ts";
import {
  MUSIC_SCHEDULER_INTERVAL_MS,
  MUSIC_START_DELAY_S,
  MUSIC_SWITCH_MARGIN_S,
} from "../audio_constants.ts";
import { audioRuntimeErrors } from "../audio_runtime_errors.ts";
import { syncTime } from "./bar_math.ts";
import type { Conductor, MusicControls } from "./conductor.ts";
import { MusicClock } from "./music_clock.ts";
import type { MusicPlayer, TrackHandover } from "./music_player.ts";
import { fadeSeconds } from "./music_player.ts";
import { isSongOf, type ResolvedScore } from "./music_requests.ts";
import type { MusicTimeline } from "./music_timeline.ts";
import type { MusicTimers } from "./music_timers.ts";
import type { NoteBank } from "./note_bank.ts";
import type { ScoreRun } from "./score_run.ts";
import type { StemBank } from "./stem_bank.ts";

/** A resolved and prepared score request, ready to start. */
export interface PreparedStart extends ResolvedScore {
  readonly options: MusicScoreOptions;
  /** Score generation its notes were prepared under. */
  readonly generation: number;
}

/** What starting scores touches. */
export interface ScoreStartsDeps {
  readonly context: BaseAudioContext;
  readonly conductor: Conductor;
  readonly player: MusicPlayer;
  readonly bank: NoteBank;
  readonly stems: StemBank;
  readonly timeline: MusicTimeline;
  readonly controls: MusicControls;
  readonly timers: MusicTimers;
  readonly log: Logger;
  /** Re-arms the beat listeners after the music changed. */
  refresh(): void;
}

/** Starts, hands over and stops scores. */
export class ScoreStarts {
  /** A `setSection` made while no score played: the next score starts there. */
  pendingSection: string | null = null;
  readonly #deps: ScoreStartsDeps;
  #running = false;
  #waiting: PreparedStart | null = null;
  #interval: unknown = null;
  #trackClock = false;
  #currentGeneration = 0;

  constructor(deps: ScoreStartsDeps) {
    this.#deps = deps;
  }

  /** True while the context runs. */
  get running(): boolean {
    return this.#running;
  }

  /** Renders the score's notes and decodes its stems; resolves when both are ready. */
  async prepare(score: MusicScore, generation: number): Promise<void> {
    await Promise.all([
      this.#deps.bank.prepare(score, generation),
      this.#deps.stems.prepare(score, generation),
    ]);
  }

  /** Starts a prepared score now, or at the unlock when the context does not run yet. */
  begin(start: PreparedStart): void {
    if (this.#running) this.#start(start);
    else this.#waiting = start;
  }

  /** Forgets a score that waits for the unlock (a newer request replaces it). */
  cancelWaiting(): void {
    this.#waiting = null;
  }

  /** The context started or stopped running. */
  setRunning(running: boolean): void {
    this.#running = running;
    const waiting = this.#waiting;
    if (running && waiting !== null) {
      this.#waiting = null;
      this.#start(waiting);
    }
    if (running) this.#ensureInterval();
    else this.#clearInterval();
    this.#deps.refresh();
  }

  /** Fades whatever plays out from now over `fadeS`. */
  stop(fadeS: number): void {
    const { context, player, conductor, timeline } = this.#deps;
    const now = context.currentTime;
    this.#waiting = null;
    player.stop({ fadeS });
    conductor.fadeOutAll(now, fadeS);
    timeline.endTracks(now);
    this.#trackClock = false;
    this.#deps.refresh();
  }

  /** Per Frame: a scheduler pass, and the clock of a track that ended on its own stops. */
  update(): void {
    const { conductor, player, timeline, context } = this.#deps;
    conductor.pass();
    timeline.prune(context.currentTime);
    if (this.#trackClock && !player.playing) {
      this.#trackClock = false;
      timeline.endTracks(context.currentTime);
      this.#deps.refresh();
    }
    if (this.#interval !== null && conductor.runs.length === 0) this.#clearInterval();
  }

  /** The player's side of the handover (M15 §9.3). */
  handover(): TrackHandover {
    return {
      boundary: (sync, nowS) => {
        const run = this.#deps.conductor.current;
        return run === null ? null : syncTime(run.clock, nowS, sync);
      },
      trackStarted: (startS, fadeS, bpm, beatsPerBar, offsetS) => {
        const { conductor, timeline } = this.#deps;
        conductor.fadeOut(startS, fadeS);
        timeline.endTracks(startS);
        this.#trackClock = bpm > 0;
        if (bpm > 0) timeline.addTrack(new MusicClock(startS - offsetS, bpm, beatsPerBar), startS);
        this.#deps.refresh();
      },
    };
  }

  /** Clears the scheduler interval. */
  dispose(): void {
    this.#waiting = null;
    this.#clearInterval();
  }

  #start(start: PreparedStart): void {
    const { context, conductor, player, bank, timeline, controls } = this.#deps;
    const now = context.currentTime;
    const score = start.score;
    const options = start.options;
    const current = conductor.current;
    const continuing = start.continuation && current !== null && continues(current, score);
    const fadeS = continuing ? 0 : fadeSeconds(options.fadeS);
    let startS: number;
    if (current !== null && current.startS > now + MUSIC_SWITCH_MARGIN_S) {
      startS = current.startS; // takes the place of a score not heard yet
    } else if (current === null && !player.playing) startS = now + MUSIC_START_DELAY_S;
    else {
      const sync = continuing ? "bar" : options.sync ?? "bar";
      startS = syncTime(current?.clock ?? timeline.clockAt(now), now, sync);
    }
    let clock: MusicClock | undefined;
    let startBar: number | undefined;
    if (continuing) {
      clock = new MusicClock(current!.clock.startS, score.bpm, score.beatsPerBar);
      startBar = Math.round(clock.beatAt(startS) / score.beatsPerBar);
    }
    if (options.intensity !== undefined) controls.intensity = clamp01(options.intensity);
    const section = this.#section(score, this.pendingSection ?? options.section);
    this.pendingSection = null;
    bank.retain(start.generation, this.#currentGeneration);
    this.#deps.stems.retain(start.generation, this.#currentGeneration);
    this.#currentGeneration = start.generation;
    const run = conductor.start({
      score,
      startS,
      fadeS,
      volumeDb: options.volumeDb ?? 0,
      section,
      clock,
      startBar,
      generation: start.generation,
    });
    player.fadeOutAt(startS, fadeS);
    timeline.endTracks(startS);
    this.#trackClock = false;
    timeline.addRun(run);
    conductor.pass();
    this.#ensureInterval();
    this.#deps.refresh();
  }

  /** The first section to play: a known name, else the score's start (unknown names log TAE9810). */
  #section(score: MusicScore, name: string | null | undefined): string | undefined {
    if (name === null || name === undefined) return undefined;
    if (score.sections.some((section) => section.name === name)) return name;
    this.#deps.log.warn(audioRuntimeErrors.unknownMusic({
      kind: "Music Section",
      name,
      candidates: score.sections.map((section) => section.name),
    }));
    return undefined;
  }

  #ensureInterval(): void {
    if (this.#interval !== null || !this.#running) return;
    if (this.#deps.conductor.runs.length === 0) return;
    this.#interval = this.#deps.timers.setInterval(
      () => this.#deps.conductor.pass(),
      MUSIC_SCHEDULER_INTERVAL_MS,
    );
  }

  #clearInterval(): void {
    if (this.#interval === null) return;
    this.#deps.timers.clearInterval(this.#interval);
    this.#interval = null;
  }
}

/** A new song continues the run's clock when both are songs of one style on the same tempo. */
function continues(run: ScoreRun, score: MusicScore): boolean {
  const style = (score as { readonly style?: unknown }).style;
  return typeof style === "string" && isSongOf(run.score, style) &&
    run.clock.bpm === score.bpm && run.clock.beatsPerBar === score.beatsPerBar &&
    run.score.tempoChanges === undefined && score.tempoChanges === undefined;
}

/** Clamped to 0..1 (NaN → 0). */
function clamp01(value: number): number {
  return value > 1 ? 1 : value > 0 ? value : 0;
}
