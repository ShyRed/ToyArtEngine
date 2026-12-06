/**
 * Music counters (M15 contract §9.2): what the note scheduler did, and the `AudioStats.music`
 * record built from them.
 *
 * @module
 */

import type { MusicStats } from "../audio_types.ts";

/** Running totals of the note scheduler. */
export class MusicCounters {
  /** Notes scheduled in total. */
  scheduled = 0;
  /** Notes scheduled after their start time had passed. */
  late = 0;
  /** Notes skipped: unknown Toy Instrument, Pitch Zone not ready, or overdue after a long stall. */
  missed = 0;
}

/** One scheduled note as automation records it (a reused record; copy what you keep). */
export interface MusicNoteRecord {
  instrument: string;
  note: number;
  velocity: number;
  layer: string;
  /** Audio time the note starts, s. */
  timeS: number;
}

/** One layer change or section switch as automation records it (a reused record). */
export interface MusicChangeRecord {
  kind: "layer" | "section";
  name: string;
  /** For layers: turned on; for sections: always true. */
  on: boolean;
  /** Audio time the change starts, s. */
  atS: number;
  bar: number;
  /** The clock's time of `bar` (equal to `atS` for every change on a boundary). */
  barTimeS: number;
}

/** What the runtime reports for `AudioStats.music`, apart from the counters. */
export interface MusicStatsParts {
  readonly source: MusicStats["source"];
  readonly score: string | null;
  readonly section: string | null;
  readonly intensity: number;
  readonly notes: number;
  readonly stolen: number;
  readonly bankBuffers: number;
}

/** The `AudioStats.music` record. */
export function musicStats(parts: MusicStatsParts, counters: MusicCounters): MusicStats {
  return {
    ...parts,
    scheduled: counters.scheduled,
    late: counters.late,
    missed: counters.missed,
  };
}
