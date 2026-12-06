/**
 * The conductor (AUD-06, AUD-09, M15 contract §5, §6.4, ADR 0098): plays Music Scores. It owns the
 * score runs (the current one and those fading out), decides the layer plan once per bar boundary
 * `MUSIC_SWITCH_MARGIN_S` before it, fades layer gains on boundaries only, chains and switches
 * Music Sections on boundaries, schedules stems and hands notes to the lookahead scheduler. Stems
 * and notes share one code path: the gains do not know what feeds them.
 *
 * @module
 */

import type { MusicScore } from "@toyart/procgen";
import {
  LAYER_FADE_IN_BARS,
  LAYER_FADE_OUT_BARS,
  MUSIC_LOOKAHEAD_S,
  MUSIC_SWITCH_MARGIN_S,
} from "../audio_constants.ts";
import { barsSeconds, barTime, nextSwitchBar } from "./bar_math.ts";
import { type MusicClock, scoreClock } from "./music_clock.ts";
import type { MusicChangeRecord, MusicCounters, MusicNoteRecord } from "./music_stats.ts";
import type { NoteLookup, NoteVoice } from "./note_bank.ts";
import { NoteScheduler, WINDOW_NOW, WINDOW_UNTIL } from "./note_scheduler.ts";
import type { NoteSlots } from "./note_slots.ts";
import {
  NEXT_BOUNDARY,
  RUN_END,
  ScoreRun,
  type SectionSegment,
  SEGMENTS_END,
  tempoPeriodBeats,
} from "./score_run.ts";
import { scheduleSegmentStems } from "./segment_stems.ts";
import { reportLayerChange, reportSectionChange } from "./change_reports.ts";

/** A run's nodes are disconnected this long after it ends, s (its last notes ring out silently). */
const RUN_DISPOSE_DELAY_S = 3;

/** The Intensity and `setLayer` overrides the plan reads (owned by the runtime's music object). */
export interface MusicControls {
  intensity: number;
  readonly overrides: Map<string, boolean>;
}

/** What the conductor plays through. */
export interface ConductorDeps {
  readonly context: BaseAudioContext;
  /** The score source gain on the music Bus. */
  readonly output: AudioNode;
  /** The note bank's lookup. */
  voice(instrument: string, note: number, out: NoteVoice): NoteLookup;
  readonly slots: NoteSlots;
  readonly controls: MusicControls;
  readonly counters: MusicCounters;
  /** A prepared stem of `section`, padded to at least `sectionS` seconds; null when not decoded. */
  stemBuffer(id: string, sectionS: number, section: string): AudioBuffer | null;
  readonly onNote?: (record: MusicNoteRecord) => void;
  readonly onChange?: (record: MusicChangeRecord) => void;
}

/** How {@link Conductor.start} starts a score. */
export interface ScoreStart {
  readonly score: MusicScore;
  /** Audio time the score is first heard, s. */
  readonly startS: number;
  /** Crossfade in from `startS`, s (0 = at full gain). */
  readonly fadeS: number;
  readonly volumeDb: number;
  /** First section name (default the score's `start`, else its first section). */
  readonly section?: string;
  /** A clock to continue (a song of the same style); default a new clock with beat 0 at `startS`. */
  readonly clock?: MusicClock;
  /** Bar of `clock` at `startS` (with `clock`). */
  readonly startBar?: number;
  /** Score generation (note bank retention). */
  readonly generation: number;
}

/** What {@link Conductor.setSection} did. */
export type SectionRequest = "scheduled" | "same" | "unknown" | "none";

/** Plays score runs on the music Bus. */
export class Conductor {
  readonly #deps: ConductorDeps;
  readonly #scheduler: NoteScheduler;
  readonly #runs: ScoreRun[] = [];
  readonly #change: MusicChangeRecord = {
    kind: "layer",
    name: "",
    on: true,
    atS: 0,
    bar: 0,
    barTimeS: 0,
  };
  #current: ScoreRun | null = null;
  #segmentIds = 0;

  constructor(deps: ConductorDeps) {
    this.#deps = deps;
    this.#scheduler = new NoteScheduler({
      voice: deps.voice,
      start: (note) => deps.slots.start(note),
      counters: deps.counters,
      onNote: deps.onNote,
    });
  }

  /** The score run that plays on (null when none, or after a fade-out or the score's end). */
  get current(): ScoreRun | null {
    return this.#current;
  }

  /** Runs still sounding (the current one and those fading out). */
  get runs(): readonly ScoreRun[] {
    return this.#runs;
  }

  /** The run heard at audio time `heardS`: the latest started one that has not ended. */
  heardRun(heardS: number): ScoreRun | null {
    const runs = this.#runs;
    for (let i = runs.length - 1; i >= 0; i--) {
      const run = runs[i];
      if (run.startS <= heardS) return heardS < run.heardUntilS ? run : null;
    }
    return null;
  }

  /** Starts a score at `start.startS`; the previous current run fades out from there. */
  start(start: ScoreStart): ScoreRun {
    const score = start.score;
    const startBar = start.startBar ?? 0;
    const clock = start.clock ?? scoreClock(start.startS, score, tempoPeriodBeats(score));
    const named = start.section ?? score.start ?? score.sections[0].name;
    const section = Math.max(0, score.sections.findIndex((spec) => spec.name === named));
    const controls = this.#deps.controls;
    this.fadeOut(start.startS, start.fadeS);
    const run = new ScoreRun(
      this.#deps.context,
      this.#deps.output,
      score,
      clock,
      start.generation,
      {
        startS: start.startS,
        startBar,
        section,
        volumeDb: start.volumeDb,
        intensity: controls.intensity,
        overrides: controls.overrides,
      },
    );
    run.fade.fade(1, start.startS, start.fadeS);
    this.#append(run, section, startBar);
    this.#runs.push(run);
    this.#current = run;
    this.#reportSection(run, startBar);
    for (let i = 0; i < run.layers.length; i++) {
      if (run.plan.states[i].active) this.#reportLayer(run, i, startBar, start.startS);
    }
    return run;
  }

  /**
   * Fades the current run out from `atS` over `fadeS` and forgets it as current. A run not heard
   * by `atS` is silenced instead.
   */
  fadeOut(atS: number, fadeS: number): void {
    const run = this.#current;
    if (run === null) return;
    this.#current = null;
    this.#fadeRun(run, atS, fadeS);
  }

  /**
   * Fades every run out from `nowS` over `fadeS` (`stop()`, M15 §9.2): the current run, and runs
   * already fading out whose fade would end later, such as one a synced `playScore` fades from a
   * bar that has not come yet.
   */
  fadeOutAll(nowS: number, fadeS: number): void {
    this.#current = null;
    const end = Math.max(nowS, this.#deps.context.currentTime) + fadeS;
    for (const run of this.#runs) {
      if (run.times[RUN_END] > end) this.#fadeRun(run, nowS, fadeS);
    }
  }

  /** Fades `run` out from `atS` over `fadeS`, cancelling its later notes and stems. */
  #fadeRun(run: ScoreRun, atS: number, fadeS: number): void {
    const from = Math.max(atS, this.#deps.context.currentTime);
    const end = from <= run.startS ? run.startS : from + fadeS;
    if (from <= run.startS) run.fade.set(0, run.startS);
    else run.fade.fade(0, from, fadeS);
    run.heardUntilS = Math.min(run.heardUntilS, Math.max(from, run.startS));
    run.times[RUN_END] = Math.min(run.times[RUN_END], end);
    for (const segment of run.segments) {
      this.#deps.slots.cancelFrom(segment.id, end);
      segment.stems?.stopAt(end);
    }
  }

  /**
   * Switches the current run to section `name` on the next switch bar; a later request before that
   * boundary replaces it. The section already heard with no switch pending is a no-op.
   */
  setSection(name: string): SectionRequest {
    const run = this.#current;
    if (run === null) return "none";
    const index = run.sectionIndex(name);
    if (index < 0) return "unknown";
    const now = this.#deps.context.currentTime;
    if (run.pendingSwitchBar < 0 && run.sectionAt(Math.max(now, run.startS)) === name) {
      return "same";
    }
    const bar = Math.max(nextSwitchBar(run.clock, now), run.startBar);
    const atS = barTime(run.clock, bar);
    const slots = this.#deps.slots;
    const kept: SectionSegment[] = [];
    for (const segment of run.segments) {
      if (segment.startBar >= bar) {
        slots.cancelFrom(segment.id, -Infinity);
        segment.stems?.stopAt(atS);
        continue;
      }
      if (segment.endBar > bar) {
        segment.endBar = bar;
        segment.endS = atS;
        slots.cancelFrom(segment.id, atS);
        segment.stems?.stopAt(atS);
      }
      kept.push(segment);
    }
    run.segments.length = 0;
    run.segments.push(...kept);
    run.times[RUN_END] = Infinity;
    run.heardUntilS = Infinity;
    this.#append(run, index, bar);
    run.pendingSwitchBar = bar;
    this.#reportSection(run, bar);
    return "scheduled";
  }

  /**
   * One scheduler pass (every Frame and every `MUSIC_SCHEDULER_INTERVAL_MS`): decides due bar
   * boundaries, chains sections, schedules stems and notes within the lookahead window and drops
   * ended runs. Allocates nothing when nothing is due.
   */
  pass(): void {
    const now = this.#deps.context.currentTime;
    const window = this.#scheduler.window;
    window[WINDOW_NOW] = now;
    const runs = this.#runs;
    for (let i = runs.length - 1; i >= 0; i--) {
      const run = runs[i];
      if (now >= run.times[RUN_END] + RUN_DISPOSE_DELAY_S) {
        runs.splice(i, 1);
        run.dispose();
        continue;
      }
      if (run === this.#current && now >= run.times[RUN_END]) this.#current = null;
      if (run === this.#current) this.#decideDue(run, now);
      window[WINDOW_UNTIL] = Math.min(now + MUSIC_LOOKAHEAD_S, run.times[RUN_END]);
      this.#scheduleUntil(run);
      this.#dropPast(run, now);
    }
  }

  /** Stops every run at once (notes and stems that have not started never sound). */
  stopAll(): void {
    const now = this.#deps.context.currentTime;
    this.#current = null;
    for (const run of this.#runs) {
      run.fade.set(0, now);
      for (const segment of run.segments) segment.stems?.stopAt(now);
      run.times[RUN_END] = Math.min(run.times[RUN_END], now);
      run.heardUntilS = Math.min(run.heardUntilS, now);
    }
    this.#deps.slots.stopAll(now);
  }

  /** Stops everything and disconnects the runs. */
  dispose(): void {
    this.stopAll();
    for (const run of this.#runs) run.dispose();
    this.#runs.length = 0;
  }

  /** Decides every boundary whose decision time (`MUSIC_SWITCH_MARGIN_S` before it) has come. */
  #decideDue(run: ScoreRun, now: number): void {
    while (run.times[NEXT_BOUNDARY] - MUSIC_SWITCH_MARGIN_S <= now) {
      const boundary = run.times[NEXT_BOUNDARY];
      // A boundary that passed during a stall keeps the layers as they are.
      if (boundary >= now) {
        const until = Math.min(boundary, now + MUSIC_LOOKAHEAD_S, run.times[RUN_END]);
        this.#scheduler.window[WINDOW_UNTIL] = until;
        this.#scheduleUntil(run);
        this.#decide(run, run.plannedBar, boundary);
      }
      run.advancePlannedBar();
    }
  }

  /** Applies the layer plan at `bar` and fades the layers that changed, starting on the boundary. */
  #decide(run: ScoreRun, bar: number, boundary: number): void {
    const controls = this.#deps.controls;
    const changed = run.plan.apply(controls.intensity, controls.overrides, bar);
    if (changed === 0) return;
    for (let i = 0; i < run.layers.length; i++) {
      if ((changed & (1 << i)) === 0) continue;
      const fader = run.layers[i].fader;
      if (run.plan.states[i].active) {
        const atS = fader.fade(1, boundary, barsSeconds(run.clock, bar, LAYER_FADE_IN_BARS));
        this.#reportLayer(run, i, bar, atS);
      } else {
        const atS = fader.fade(0, boundary, barsSeconds(run.clock, bar, LAYER_FADE_OUT_BARS));
        run.fadeOutEnds[i] = fader.fadeEndS;
        this.#reportLayer(run, i, bar, atS);
      }
    }
  }

  /**
   * Chains sections, schedules stems and schedules notes before the scheduler window's end
   * (read from the typed window, so per-Frame passes never box the time).
   */
  #scheduleUntil(run: ScoreRun): void {
    const untilS = this.#scheduler.window[WINDOW_UNTIL];
    this.#extend(run);
    const segments = run.segments;
    for (let i = 0; i < segments.length; i++) {
      const segment = segments[i];
      if (!segment.stemsScheduled && segment.startS < untilS) {
        scheduleSegmentStems(this.#deps, run, segment);
      }
    }
    this.#scheduler.scheduleRun(run);
  }

  /** Appends the following sections while the planned segments end before the window's end. */
  #extend(run: ScoreRun): void {
    const untilS = this.#scheduler.window[WINDOW_UNTIL];
    while (run.times[SEGMENTS_END] < untilS && run.times[RUN_END] === Infinity) {
      const last = run.segments[run.segments.length - 1];
      // Its stems exist before the chain decides whether they loop on or stop.
      if (!last.stemsScheduled) scheduleSegmentStems(this.#deps, run, last);
      const next = run.nextSection(last.section);
      // Stems loop on their own: stop them where their section ends unless it loops on.
      if (next !== last.section) last.stems?.stopAt(last.endS);
      if (next < 0) {
        run.times[RUN_END] = run.times[SEGMENTS_END];
        run.heardUntilS = run.times[SEGMENTS_END];
        return;
      }
      const segment = this.#append(run, next, last.endBar);
      if (next === last.section && last.stems !== null) {
        // The section loops: its stems loop on (their loop is the section's length).
        segment.stems = last.stems;
        segment.stemsScheduled = true;
        last.stems = null;
      }
    }
  }

  /** Adds a segment of `section` from `startBar`. */
  #append(run: ScoreRun, section: number, startBar: number): SectionSegment {
    const layers = run.layers.length;
    const endBar = startBar + run.score.sections[section].bars;
    const segment: SectionSegment = {
      id: ++this.#segmentIds,
      section,
      startBar,
      endBar,
      startS: barTime(run.clock, startBar),
      endS: barTime(run.clock, endBar),
      cursors: new Int32Array(layers),
      nextTimes: new Float64Array(layers).fill(NaN),
      stems: null,
      stemsScheduled: false,
    };
    run.segments.push(segment);
    run.times[SEGMENTS_END] = segment.endS;
    return segment;
  }

  /** Drops segments that ended before `now` (keeping the last) and clears a heard switch. */
  #dropPast(run: ScoreRun, now: number): void {
    const segments = run.segments;
    while (segments.length > 1 && segments[0].endS <= now) {
      segments.shift();
    }
    if (run.pendingSwitchBar >= 0 && segments[0].startBar >= run.pendingSwitchBar) {
      run.pendingSwitchBar = -1;
    }
  }

  #reportLayer(run: ScoreRun, layer: number, bar: number, atS: number): void {
    const onChange = this.#deps.onChange;
    if (onChange !== undefined) reportLayerChange(onChange, this.#change, run, layer, bar, atS);
  }

  #reportSection(run: ScoreRun, bar: number): void {
    const onChange = this.#deps.onChange;
    if (onChange !== undefined) reportSectionChange(onChange, this.#change, run, bar);
  }
}
