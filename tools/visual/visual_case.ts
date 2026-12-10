/**
 * The cases of the QA-04 visual manifest (M03 contract §13.3, M21 §17.2, M22 §19.1): the Quality
 * and Level names a case may use, the case type and its readers (the `ui` object: `visual_case_ui.ts`). `visual_manifest.ts` parses the whole
 * manifest with these and re-exports the public names.
 *
 * @module
 */

import { isObject, type Json, Problems } from "./manifest_problems.ts";
import { readCaseUi, type VisualCaseUi } from "./visual_case_ui.ts";

/**
 * A Quality Preset name: `@toyart/render`'s `QualityLevel`, repeated because tools/visual imports
 * no render code (`layering_scan_test.ts`); `visual_manifest_test.ts` keeps the two equal.
 */
export type QualityLevel = "low" | "medium" | "high" | "ultra";

/** Every Quality Preset name, low to ultra (`QUALITY_LEVELS` of `@toyart/render`). */
export const VISUAL_QUALITY_LEVELS: readonly QualityLevel[] = ["low", "medium", "high", "ultra"];

/**
 * The sandbox Levels a visual case can capture: the M03 reference Levels (§13.1), the four Look
 * Target Levels (M21 §17.1) and the Toy Figure crowd (M21 §15).
 */
export const VISUAL_LEVELS = [
  "referenceDiorama",
  "referenceStorybook",
  "lookMeadow",
  "lookGlade",
  "lookVillage",
  "lookDesert",
  "toyFigureCrowd",
] as const;

/** A Level name of {@link VISUAL_LEVELS}. */
export type VisualLevel = typeof VISUAL_LEVELS[number];

/** Comparator thresholds (§13.4). */
export interface DiffThresholds {
  /** OKLab ΔE of the blurred images above which a pixel differs. */
  readonly pixelDeltaE: number;
  /** Max fraction of differing pixels in the whole image. */
  readonly maxDiffFraction: number;
  /** Max fraction of differing pixels in any 32×32 tile (catches one lost outline). */
  readonly maxTileFraction: number;
  /** Max mean ΔE over all pixels (catches global grading drift). */
  readonly maxMeanDeltaE: number;
}

/** One capture of the manifest. */
export interface VisualCase {
  /** kebab-case; also the PNG file name. */
  readonly id: string;
  readonly level: VisualLevel;
  readonly quality: QualityLevel;
  /** JSON StyleSpec (a preset id or { blend, overrides }) applied with __toyart.setStyle after the load. */
  readonly style?: unknown;
  /** "match" (default): compare to its own PNG. "differs": MUST fail the thresholds against `against`. */
  readonly expect?: "match" | "differs";
  readonly against?: string;
  /** Per-case overrides of the global thresholds (only looser for named expensive passes). */
  readonly thresholds?: Partial<DiffThresholds>;
  /** Why the case needs its own thresholds; required with `thresholds`. */
  readonly thresholdReason?: string;
  /** Capture at the frozen render time `capture.frozenTimeS` (`?frozen=`, M21 §16). */
  readonly frozen?: boolean;
  /** "generation": wait for generated content, Texture Bakes and the warm-up before stepping. */
  readonly waitFor?: "generation";
  /**
   * "differs" only: the most the capture may differ from `against` (diffFraction and mean ΔE), so a
   * negative control proves its one intended change, not a blank or broken frame.
   */
  readonly differsAtMost?: { readonly diffFraction?: number; readonly meanDeltaE?: number };
  /** "differs" only: checklist probes that must still pass (the change leaves them intact). */
  readonly probesPass?: readonly string[];
  /**
   * Who adds the case's Level (for example "M21 stream T"): the runner skips a pending case with a
   * message naming it, and the stream that adds the Level removes the field.
   */
  readonly pending?: string;
  /**
   * The name of an Entity of the Level (a marker); the runner moves the Player Character (the
   * Entity named "hero") to its position before stepping, so the camera rig frames that spot.
   */
  readonly viewpoint?: string;
  /**
   * A kebab-case series id: the cases of one series (same Level and Quality, manifest order) are
   * also compared pairwise, each consecutive pair differing by a mean ΔE below
   * `maxMeanDeltaE × 2` of the later case's thresholds (the "no pop" rule, M21 §17.2).
   */
  readonly series?: string;
  /**
   * M22 (§19.1): the case captures this UI state as a page screenshot (the query sets `ui=1`);
   * see `visual_case_ui.ts`. Only `match` cases.
   */
  readonly ui?: VisualCaseUi;
}

const THRESHOLD_KEYS: readonly (keyof DiffThresholds)[] = [
  "pixelDeltaE",
  "maxDiffFraction",
  "maxTileFraction",
  "maxMeanDeltaE",
];
const CASE_KEYS = [
  "id",
  "level",
  "quality",
  "style",
  "expect",
  "against",
  "thresholds",
  "thresholdReason",
  "frozen",
  "waitFor",
  "differsAtMost",
  "probesPass",
  "pending",
  "viewpoint",
  "series",
  "ui",
];
const KEBAB_CASE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Read a thresholds object (`partial`: a per-case override with any subset of keys). */
export function readThresholds(value: unknown, path: string, problems: Problems, partial: boolean) {
  const object = problems.object(value, path, THRESHOLD_KEYS);
  for (const key of THRESHOLD_KEYS) {
    if (partial && object[key] === undefined) continue;
    problems.positive(object[key], `${path}.${key}`, false);
  }
  return object as unknown as DiffThresholds;
}

/** Read and validate one case. */
export function readCase(value: unknown, path: string, problems: Problems): VisualCase {
  const object = problems.object(value, path, CASE_KEYS);
  if (typeof object.id !== "string" || !KEBAB_CASE.test(object.id)) {
    problems.add(`${path}.id`, "must be a kebab-case string");
  }
  if (!(VISUAL_LEVELS as readonly unknown[]).includes(object.level)) {
    problems.add(`${path}.level`, `must be one of ${VISUAL_LEVELS.join(", ")}`);
  }
  if (!(VISUAL_QUALITY_LEVELS as readonly unknown[]).includes(object.quality)) {
    problems.add(`${path}.quality`, `must be one of ${VISUAL_QUALITY_LEVELS.join(", ")}`);
  }
  readExpect(object, path, problems);
  readThresholdOverride(object, path, problems);
  problems.optionalBoolean(object.frozen, `${path}.frozen`);
  if (object.waitFor !== undefined && object.waitFor !== "generation") {
    problems.add(`${path}.waitFor`, `must be "generation"`);
  }
  readDiffersBounds(object, path, problems);
  for (const key of ["pending", "viewpoint"]) {
    const value = object[key];
    if (value !== undefined && (typeof value !== "string" || value.trim() === "")) {
      problems.add(`${path}.${key}`, "must be a non-empty string");
    }
  }
  if (
    object.series !== undefined && (typeof object.series !== "string" ||
      !KEBAB_CASE.test(object.series))
  ) {
    problems.add(`${path}.series`, "must be a kebab-case string");
  }
  if (object.ui !== undefined) {
    readCaseUi(object.ui, `${path}.ui`, problems);
    if (object.expect === "differs") problems.add(`${path}.ui`, `is only allowed in "match" cases`);
    for (const key of ["frozen", "viewpoint", "series", "style"]) {
      if (object[key] !== undefined) problems.add(`${path}.${key}`, "is not allowed with ui");
    }
  }
  return object as unknown as VisualCase;
}

function readExpect(object: Json, path: string, problems: Problems): void {
  if (object.expect !== undefined && object.expect !== "match" && object.expect !== "differs") {
    problems.add(`${path}.expect`, `must be "match" or "differs"`);
  }
  if (object.expect === "differs" && typeof object.against !== "string") {
    problems.add(`${path}.against`, `is required when expect is "differs"`);
  }
  if (object.expect !== "differs" && object.against !== undefined) {
    problems.add(`${path}.against`, `is only allowed when expect is "differs"`);
  }
}

function readThresholdOverride(object: Json, path: string, problems: Problems): void {
  if (object.thresholds !== undefined) {
    readThresholds(object.thresholds, `${path}.thresholds`, problems, true);
    const reason = object.thresholdReason;
    if (typeof reason !== "string" || reason.trim() === "") {
      problems.add(`${path}.thresholdReason`, "is required (a non-empty string) with thresholds");
    }
  } else if (object.thresholdReason !== undefined) {
    problems.add(`${path}.thresholdReason`, "is only allowed with thresholds");
  }
}

function readDiffersBounds(object: Json, path: string, problems: Problems): void {
  for (const key of ["differsAtMost", "probesPass"]) {
    if (object[key] !== undefined && object.expect !== "differs") {
      problems.add(`${path}.${key}`, `is only allowed when expect is "differs"`);
    }
  }
  if (object.differsAtMost !== undefined) {
    const bounds = problems.object(object.differsAtMost, `${path}.differsAtMost`, [
      "diffFraction",
      "meanDeltaE",
    ]);
    for (const key of ["diffFraction", "meanDeltaE"]) {
      if (bounds[key] !== undefined) {
        problems.positive(bounds[key], `${path}.differsAtMost.${key}`, false);
      }
    }
  }
  if (object.probesPass !== undefined) {
    problems.strings(object.probesPass, `${path}.probesPass`, true);
  }
}

/** Per-case thresholds may only loosen the global ones (§17.2: named expensive passes). */
function checkLooserThresholds(
  cases: readonly VisualCase[],
  global: DiffThresholds,
  problems: Problems,
): void {
  for (const [index, item] of cases.entries()) {
    for (const key of THRESHOLD_KEYS) {
      const own = item.thresholds?.[key];
      if (typeof own === "number" && typeof global[key] === "number" && own < global[key]) {
        problems.add(
          `cases[${index}].thresholds.${key}`,
          `must not be stricter than the global ${global[key]}`,
        );
      }
    }
  }
}

/** A series has at least two cases, all `match` on one Level and Quality. */
function checkSeries(cases: readonly VisualCase[], problems: Problems): void {
  const bySeries = new Map<string, VisualCase[]>();
  for (const item of cases) {
    if (typeof item.series !== "string") continue;
    bySeries.set(item.series, [...(bySeries.get(item.series) ?? []), item]);
  }
  for (const [series, members] of bySeries) {
    if (members.length < 2) problems.add(`series ${series}`, "needs at least two cases");
    const first = members[0];
    if (members.some((item) => item.level !== first.level || item.quality !== first.quality)) {
      problems.add(`series ${series}`, "cases must share one Level and Quality");
    }
    if (members.some((item) => (item.expect ?? "match") !== "match")) {
      problems.add(`series ${series}`, `cases must be "match" cases`);
    }
  }
}

function checkReferences(cases: readonly VisualCase[], problems: Problems): void {
  const ids = new Set<string>();
  for (const [index, item] of cases.entries()) {
    if (ids.has(item.id)) problems.add(`cases[${index}].id`, `duplicate id "${item.id}"`);
    ids.add(item.id);
  }
  for (const [index, item] of cases.entries()) {
    if (item.expect !== "differs" || typeof item.against !== "string") continue;
    const target = cases.find((other) => other.id === item.against);
    if (target === undefined) {
      problems.add(`cases[${index}].against`, `names no case ("${item.against}")`);
    } else if ((target.expect ?? "match") !== "match") {
      problems.add(`cases[${index}].against`, `must name a "match" case ("${item.against}")`);
    }
  }
}

/**
 * Checks across the case list: unique ids, negative controls naming a `match` case, series rules
 * and per-case thresholds that only loosen `global`.
 */
export function checkCases(
  cases: readonly VisualCase[],
  global: unknown,
  problems: Problems,
): void {
  checkReferences(cases, problems);
  checkSeries(cases, problems);
  if (isObject(global)) checkLooserThresholds(cases, global as unknown as DiffThresholds, problems);
}
