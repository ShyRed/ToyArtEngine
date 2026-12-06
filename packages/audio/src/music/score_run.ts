/**
 * One run of a Music Score (AUD-06, M15 contract §5, ADR 0098): its Music Clock, its gain graph
 * (`layer fade → layer trim → run fade → run volume → output`), its layer plan and the Music
 * Section segments it plays. The conductor drives runs; the note scheduler reads them.
 *
 * Times the per-Frame pass compares are cached in a `Float64Array` (see {@link NEXT_BOUNDARY}), so a pass
 * with nothing due computes and allocates nothing.
 *
 * @module
 */

import type { MusicScore, MusicSectionSpec } from "@toyart/procgen";
import { dbToGain } from "../mixer/gain_math.ts";
import { barTime } from "./bar_math.ts";
import { GainFader } from "./gain_fader.ts";
import { LayerPlan } from "./layer_plan.ts";
import type { MusicClock } from "./music_clock.ts";
import type { StemSet } from "./stem_player.ts";

/** {@link ScoreRun.times} index: audio time of the first bar whose layer plan is not decided. */
export const NEXT_BOUNDARY = 0;
/** {@link ScoreRun.times} index: audio time the last planned segment ends. */
export const SEGMENTS_END = 1;
/** {@link ScoreRun.times} index: audio time the run ends (fade-out or score end), else Infinity. */
export const RUN_END = 2;

/**
 * Beats of one pass of a score with tempo changes whose section chain returns to its start
 * section (a looping MIDI file): its tempo map repeats every pass. 0 when the score has no tempo
 * changes, ends, or loops back to a section other than its start.
 */
export function tempoPeriodBeats(score: MusicScore): number {
  if (score.tempoChanges === undefined || score.tempoChanges.length === 0) return 0;
  const sections = score.sections;
  const indexOf = (name: string) => sections.findIndex((section) => section.name === name);
  const start = Math.max(0, score.start === undefined ? 0 : indexOf(score.start));
  const seen = new Set<number>();
  let bars = 0;
  for (let section = start; !seen.has(section);) {
    seen.add(section);
    bars += sections[section].bars;
    const next = sections[section].next;
    if (next === null) return 0;
    const following = next === undefined ? section : indexOf(next);
    if (following === start) return bars * score.beatsPerBar;
    if (following < 0) return 0;
    section = following;
  }
  return 0;
}

/** One Music Section played from a bar: a run plays a chain of them. */
export interface SectionSegment {
  /** Unique per conductor: the note slots' group of its notes. */
  readonly id: number;
  /** Index into the score's sections. */
  readonly section: number;
  readonly startBar: number;
  /** First bar after the segment (a section switch may shorten it). */
  endBar: number;
  /** Audio time of `startBar`, s. */
  readonly startS: number;
  /** Audio time of `endBar`, s. */
  endS: number;
  /** Per layer: index of the next note to schedule. */
  readonly cursors: Int32Array;
  /** Per layer: audio time of that note (NaN = not computed yet). */
  readonly nextTimes: Float64Array;
  /** The section's stems once scheduled; carried over while the section loops. */
  stems: StemSet | null;
  /** True once its stems were scheduled (or it has none). */
  stemsScheduled: boolean;
}

/** One Music Layer's nodes. */
export interface RunLayer {
  readonly name: string;
  /** Takes the layer fades; notes and stems connect here. */
  readonly node: GainNode;
  readonly fader: GainFader;
  readonly trim: GainNode;
}

/** How a run starts. */
export interface RunStart {
  /** Audio time the first segment starts, s. */
  readonly startS: number;
  /** Bar of the clock the first segment starts on (0, or later when a song continues a clock). */
  readonly startBar: number;
  /** First section (default the score's `start`, else its first). */
  readonly section: number;
  readonly volumeDb: number;
  readonly intensity: number;
  readonly overrides: ReadonlyMap<string, boolean>;
}

/** A playing (or fading) score. */
export class ScoreRun {
  readonly score: MusicScore;
  readonly clock: MusicClock;
  /** Score generation (note bank retention). */
  readonly generation: number;
  readonly startS: number;
  readonly startBar: number;
  readonly layers: readonly RunLayer[];
  readonly plan: LayerPlan;
  /** The run's crossfade gain. */
  readonly fade: GainFader;
  readonly #fadeNode: GainNode;
  readonly #volume: GainNode;
  /** Cached times, see {@link NEXT_BOUNDARY}. */
  readonly times = new Float64Array(3);
  /** Per layer: audio time its last fade-out ends (notes before it still play). */
  readonly fadeOutEnds: Float64Array;
  /** Segments in order: the heard one first, then the planned ones. */
  readonly segments: SectionSegment[] = [];
  /** First bar whose layer plan is not decided yet. */
  plannedBar: number;
  /** Bar of a requested section switch not heard yet; -1 when none. */
  pendingSwitchBar = -1;
  /** Audio time the run stops being the heard music (fade-out start or score end), else Infinity. */
  heardUntilS = Infinity;

  constructor(
    context: BaseAudioContext,
    output: AudioNode,
    score: MusicScore,
    clock: MusicClock,
    generation: number,
    start: RunStart,
  ) {
    this.score = score;
    this.clock = clock;
    this.generation = generation;
    this.startS = start.startS;
    this.startBar = start.startBar;
    this.#volume = context.createGain();
    this.#volume.gain.value = dbToGain(start.volumeDb);
    this.#fadeNode = context.createGain();
    this.#fadeNode.connect(this.#volume).connect(output);
    this.fade = new GainFader(this.#fadeNode.gain, context);
    this.plan = new LayerPlan(score.layers, start.intensity, start.overrides, start.startBar);
    this.layers = score.layers.map((spec, i) => {
      const node = context.createGain();
      const trim = context.createGain();
      trim.gain.value = dbToGain(spec.gainDb ?? 0);
      node.connect(trim).connect(this.#fadeNode);
      const fader = new GainFader(node.gain, context);
      // The score's first boundary starts its active layers at full gain.
      fader.set(this.plan.states[i].active ? 1 : 0, start.startS);
      return { name: spec.name, node, fader, trim };
    });
    this.fadeOutEnds = new Float64Array(score.layers.length);
    this.plannedBar = start.startBar + 1;
    this.times[NEXT_BOUNDARY] = barTime(clock, this.plannedBar);
    this.times[RUN_END] = Infinity;
  }

  /** Beats per bar of the score. */
  get beatsPerBar(): number {
    return this.clock.beatsPerBar;
  }

  /** The section spec of a segment. */
  sectionOf(segment: SectionSegment): MusicSectionSpec {
    return this.score.sections[segment.section];
  }

  /** Index of a section by name, -1 when unknown. */
  sectionIndex(name: string): number {
    return this.score.sections.findIndex((section) => section.name === name);
  }

  /** The section following `section` (its `next`, default itself), -1 when the score ends. */
  nextSection(section: number): number {
    const next = this.score.sections[section].next;
    if (next === null) return -1;
    return next === undefined ? section : this.sectionIndex(next);
  }

  /** The segment playing at a bar, else null. */
  segmentAtBar(bar: number): SectionSegment | null {
    for (const segment of this.segments) {
      if (segment.startBar <= bar && bar < segment.endBar) return segment;
    }
    return null;
  }

  /** The section name heard at audio time `timeS`, null before the run or after its last segment. */
  sectionAt(timeS: number): string | null {
    if (timeS < this.startS) return null;
    return this.sectionNameAtBar(Math.floor(this.clock.beatAt(timeS) / this.beatsPerBar));
  }

  /** The section name playing at a bar, null when no segment covers it. */
  sectionNameAtBar(bar: number): string | null {
    const segment = this.segmentAtBar(bar);
    return segment === null ? null : this.score.sections[segment.section].name;
  }

  /** Advances the plan to the next bar and caches its boundary time. */
  advancePlannedBar(): void {
    this.plannedBar++;
    this.times[NEXT_BOUNDARY] = barTime(this.clock, this.plannedBar);
  }

  /** Disconnects the run's nodes (after its notes and stems ended). */
  dispose(): void {
    for (const layer of this.layers) {
      layer.node.disconnect();
      layer.trim.disconnect();
    }
    this.#fadeNode.disconnect();
    this.#volume.disconnect();
  }
}
