/**
 * The M21 rules of the QA-04 runner that do not touch the browser (M21 contract §17.2): the page
 * query of a case (frozen render time), pending cases, which checklist probes a Level is held to,
 * the case filter and the pairwise "no pop" rule of a series (shards: `visual_shards.ts`). `visual.e2e.ts`
 * drives the browser and calls these. Not a test file.
 *
 * @module
 */

import { compareImages } from "../../../tools/visual/compare_images.ts";
import type { RgbaImage } from "../../../tools/visual/rgba_image.ts";
import {
  caseThresholds,
  frozenTimeS,
  uiCaseQuery,
  type VisualCase,
  type VisualManifest,
} from "../../../tools/visual/visual_manifest.ts";
import { LOOK_READY_TIMEOUT_MS } from "./look_checks.ts";

/** How many times `maxMeanDeltaE` two consecutive captures of a series may differ (§17.2). */
export const SERIES_POP_FACTOR = 2;

/**
 * The page query of a case: the M03 query plus `frozen=<capture.frozenTimeS>` for frozen cases. A
 * UI case (M22 §19.1) sets `ui=1` (and its locale) instead of `ui=0` and always freezes render
 * time: its page screenshot includes the live canvas behind the UI.
 */
export function caseQuery(manifest: VisualManifest, visualCase: VisualCase): string {
  const base =
    `level=${visualCase.level}&quality=${visualCase.quality}&renderer=webgl2&automation=1&paused=1&seed=1`;
  if (visualCase.ui !== undefined) {
    return `${base}&${uiCaseQuery(visualCase.ui)}&frozen=${frozenTimeS(manifest)}`;
  }
  const query = `${base}&ui=0`;
  return visualCase.frozen === true ? `${query}&frozen=${frozenTimeS(manifest)}` : query;
}

/**
 * How long the M03 reference cases may take to become ready (and settle), ms: a hang guard (ADR
 * 0136), about ten times the slowest open measured on CI (`blend50-medium`, 17 s).
 */
export const REFERENCE_CASE_READY_TIMEOUT_MS = 180_000;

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

/** The probes that read the capture at the art-style reference size (1920 × 1080). */
export const READABILITY_PROBES: readonly string[] = ["heroReadable", "gearReadable"];

/** The probe every UI case (M22 §19.1) is held to: the overflow probe (`ui_overflow_probe.ts`). */
export const UI_OVERFLOW_PROBE = "uiOverflow";

/**
 * The checklist probes a case is held to: the M03 reference Levels carry the hero and the gear;
 * the Look Targets only a hero (their Toy Figure); the Toy Figure crowd has neither. A case with a
 * `viewpoint` is a dedicated crop of one pass (god rays, PCSS, a Style Zone blend, an Impostor fade
 * step): it keeps `noPureBlack`, and its Level's base case at that Quality checks the hero. A UI
 * case (M22 §19.1) is held to the overflow probe only.
 */
export function checkedProbeNames(
  visualCase: Pick<VisualCase, "level" | "viewpoint" | "ui">,
): readonly string[] {
  if (visualCase.ui !== undefined) return [UI_OVERFLOW_PROBE];
  const level = visualCase.level;
  if (level === "referenceDiorama" || level === "referenceStorybook") {
    return ["noPureBlack", "heroReadable", "gearReadable"];
  }
  if (level === "toyFigureCrowd" || visualCase.viewpoint !== undefined) return ["noPureBlack"];
  return ["noPureBlack", "heroReadable"];
}

/**
 * Whether the case needs the 1920 × 1080 readability capture: only when it checks a readability
 * probe (on SwiftShader that capture costs as much as the two 640 × 360 captures together).
 */
export function needsReadabilityCapture(
  visualCase: Pick<VisualCase, "level" | "viewpoint" | "ui">,
): boolean {
  return checkedProbeNames(visualCase).some((name) => READABILITY_PROBES.includes(name));
}

/**
 * `TOYART_VISUAL_CASES=<id>[,<id>...]`: only these cases (a local rerun of one failing case); all
 * cases when unset or empty. Throws on an unknown id, so a typo cannot silently run nothing.
 */
export function filterVisualCases(
  cases: readonly VisualCase[],
  value: string | undefined,
): VisualCase[] {
  const ids = (value ?? "").split(",").map((id) => id.trim()).filter((id) => id !== "");
  if (ids.length === 0) return [...cases];
  const unknown = ids.filter((id) => !cases.some((item) => item.id === id));
  if (unknown.length > 0) throw new Error(`TOYART_VISUAL_CASES: no case ${unknown.join(", ")}`);
  return cases.filter((item) => ids.includes(item.id));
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
