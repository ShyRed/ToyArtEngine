/**
 * The stems of one section segment (AUD-07, M15 contract §6.3): the conductor starts them on the
 * segment's first bar, one looping source per layer that names a stem.
 *
 * @module
 */

import { barsSeconds } from "./bar_math.ts";
import type { ScoreRun, SectionSegment } from "./score_run.ts";
import { StemSet } from "./stem_player.ts";

/** What {@link scheduleSegmentStems} needs from the conductor. */
export interface SegmentStemsDeps {
  readonly context: BaseAudioContext;
  /** The decoded, section-length buffer of a stem, else null (not loaded or failed). */
  stemBuffer(id: string, sectionS: number, section: string): AudioBuffer | null;
}

/**
 * Starts `segment`'s stems on its first bar into their layers and marks the segment scheduled. A
 * segment cut short (a switch before its last bar) stops them where it ends.
 */
export function scheduleSegmentStems(
  deps: SegmentStemsDeps,
  run: ScoreRun,
  segment: SectionSegment,
): void {
  segment.stemsScheduled = true;
  const spec = run.sectionOf(segment);
  if (spec.stems === undefined) return;
  const sectionS = barsSeconds(run.clock, segment.startBar, spec.bars);
  let stems: StemSet | null = null;
  for (const layer of run.layers) {
    const id = Object.hasOwn(spec.stems, layer.name) ? spec.stems[layer.name] : undefined;
    if (id === undefined) continue;
    const buffer = deps.stemBuffer(id, sectionS, spec.name);
    if (buffer === null) continue;
    stems ??= new StemSet(deps.context, segment.startS);
    stems.add(buffer, sectionS, layer.node);
  }
  segment.stems = stems;
  if (segment.endBar < segment.startBar + spec.bars) {
    stems?.stopAt(segment.endS);
  }
}
