/**
 * The M21 rules of the QA-04 runner that do not touch the browser (M21 contract §17.2): the page
 * query of a case (frozen render time), pending cases, which checklist probes a Level is held to,
 * shards that keep a series together, and the pairwise "no pop" rule of a series. `visual.e2e.ts`
 * drives the browser and calls these. Not a test file.
 *
 * @module
 */

import { compareImages } from "../../../tools/visual/compare_images.ts";
import type { RgbaImage } from "../../../tools/visual/rgba_image.ts";
import {
  caseThresholds,
  frozenTimeS,
  type VisualCase,
  type VisualManifest,
} from "../../../tools/visual/visual_manifest.ts";
import type { VisualShard } from "./visual_runner.ts";
import { LOOK_READY_TIMEOUT_MS } from "./look_checks.ts";

/** How many times `maxMeanDeltaE` two consecutive captures of a series may differ (§17.2). */
export const SERIES_POP_FACTOR = 2;

/** The page query of a case: the M03 query plus `frozen=<capture.frozenTimeS>` for frozen cases. */
export function caseQuery(manifest: VisualManifest, visualCase: VisualCase): string {
  const query =
    `level=${visualCase.level}&quality=${visualCase.quality}&renderer=webgl2&automation=1&paused=1&seed=1&ui=0`;
  return visualCase.frozen === true ? `${query}&frozen=${frozenTimeS(manifest)}` : query;
}

/** How long the M03 reference cases may take to become ready, ms (the hello scenario's limit). */
export const REFERENCE_CASE_READY_TIMEOUT_MS = 60_000;

/**
 * How long the page of a case may take to become ready, ms: a case that waits for generated
 * content (the Look Target, crowd and series cases) gets the Look Target limit, because its cold
 * open generates, bakes and compiles every pipeline behind the loading Screen.
 */
export function caseReadyTimeoutMs(visualCase: VisualCase): number {
  return visualCase.waitFor === "generation"
    ? LOOK_READY_TIMEOUT_MS
    : REFERENCE_CASE_READY_TIMEOUT_MS;
}

/** The skip message of a pending case, or null when the case runs. */
export function pendingNote(visualCase: VisualCase): string | null {
  if (visualCase.pending === undefined) return null;
  return `visual case ${visualCase.id} skipped: Level ${visualCase.level} is pending (${visualCase.pending})`;
}

/**
 * The checklist probes a case of `level` is held to: the M03 reference Levels carry the hero and
 * the gear; the Look Targets only a hero (their Toy Figure); the Toy Figure crowd has neither.
 */
export function checkedProbeNames(level: VisualCase["level"]): readonly string[] {
  if (level === "referenceDiorama" || level === "referenceStorybook") {
    return ["noPureBlack", "heroReadable", "gearReadable"];
  }
  return level === "toyFigureCrowd" ? ["noPureBlack"] : ["noPureBlack", "heroReadable"];
}

/**
 * The cases of one visual shard: round robin over units in manifest order, where a unit is a case
 * or a whole series (placed where its first case is), so the pairwise series rule sees every
 * capture of its series in one run. The shards of one count partition the cases.
 */
export function shardVisualCases(
  cases: readonly VisualCase[],
  shard: VisualShard | null,
): VisualCase[] {
  if (shard === null) return [...cases];
  const units: VisualCase[][] = [];
  const seriesUnits = new Map<string, VisualCase[]>();
  for (const item of cases) {
    if (item.series === undefined) {
      units.push([item]);
      continue;
    }
    const unit = seriesUnits.get(item.series);
    if (unit !== undefined) {
      unit.push(item);
      continue;
    }
    const created = [item];
    seriesUnits.set(item.series, created);
    units.push(created);
  }
  return units.filter((_, position) => position % shard.count === shard.index - 1).flat();
}

/** One broken pair of a series. */
export interface SeriesPop {
  /** The later case of the pair (the one that "popped"). */
  readonly id: string;
  readonly previous: string;
  readonly meanDeltaE: number;
  readonly limit: number;
}

/**
 * The "no pop" rule (§17.2): for each series, every consecutive pair of captured cases (manifest
 * order) must differ by a mean ΔE below {@link SERIES_POP_FACTOR} × `maxMeanDeltaE` of the later
 * case's thresholds. Cases without a capture (pending, failed) are left out of the pairs.
 */
export async function seriesPops(
  manifest: VisualManifest,
  captures: ReadonlyMap<string, RgbaImage>,
): Promise<SeriesPop[]> {
  const pops: SeriesPop[] = [];
  const seriesIds = [...new Set(manifest.cases.flatMap((c) => c.series ?? []))];
  for (const series of seriesIds) {
    const members = manifest.cases.filter((c) => c.series === series && captures.has(c.id));
    for (let i = 1; i < members.length; i++) {
      const thresholds = caseThresholds(manifest, members[i]);
      const result = await compareImages(
        captures.get(members[i - 1].id)!,
        captures.get(members[i].id)!,
        thresholds,
      );
      const limit = SERIES_POP_FACTOR * thresholds.maxMeanDeltaE;
      // A size mismatch has no mean ΔE: it can only be a pop.
      const meanDeltaE = result.failure === "size" ? Infinity : result.meanDeltaE;
      if (!(meanDeltaE < limit)) {
        pops.push({ id: members[i].id, previous: members[i - 1].id, meanDeltaE, limit });
      }
    }
  }
  return pops;
}

/** The failure text of a pop, appended to the later case's report entry. */
export function seriesPopFailure(pop: SeriesPop): string {
  return `pops against ${pop.previous}: mean ΔE ${pop.meanDeltaE.toFixed(4)} >= ${
    pop.limit.toFixed(4)
  } (series no-pop rule)`;
}
