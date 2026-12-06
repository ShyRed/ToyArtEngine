/**
 * The conductor's change reports (AUD-07, M15 contract §11): a layer fading in or out and a
 * Music Section starting, written into one reused record for `onChange` (stats and the F2 panel).
 *
 * @module
 */

import { barTime } from "./bar_math.ts";
import type { MusicChangeRecord } from "./music_stats.ts";
import type { ScoreRun } from "./score_run.ts";

/** Reports layer `layer` of `run` turning on or off at `atS`, decided for `bar`. */
export function reportLayerChange(
  onChange: (record: MusicChangeRecord) => void,
  record: MusicChangeRecord,
  run: ScoreRun,
  layer: number,
  bar: number,
  atS: number,
): void {
  record.kind = "layer";
  record.name = run.layers[layer].name;
  record.on = run.plan.states[layer].active;
  record.atS = atS;
  record.bar = bar;
  record.barTimeS = barTime(run.clock, bar);
  onChange(record);
}

/** Reports the section of `run` that starts on `bar` ("" when no segment covers it). */
export function reportSectionChange(
  onChange: (record: MusicChangeRecord) => void,
  record: MusicChangeRecord,
  run: ScoreRun,
  bar: number,
): void {
  record.kind = "section";
  record.name = run.sectionNameAtBar(bar) ?? "";
  record.on = true;
  record.atS = barTime(run.clock, bar);
  record.bar = bar;
  record.barTimeS = record.atS;
  onChange(record);
}
