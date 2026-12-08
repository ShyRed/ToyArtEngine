/**
 * The QA-04 baseline manifest, `apps/sandbox/baselines/manifest.json` (M03 contract §13.3, format
 * version 2 of the M21 contract §17.2): cases, capture settings, comparator thresholds, program
 * and draw-call budgets, the Playwright version and the Chromium flags. {@link parseVisualManifest}
 * validates it and throws one error that lists every problem; a version 1 manifest throws TAE9723
 * with the migration hint.
 *
 * Version 2 adds the `ultra` Quality (cases and `programBudget`), `capture.frozenTimeS`, and per
 * case `frozen`, `thresholdReason` (required with `thresholds`) and `waitFor`.
 *
 * @module
 */

import { toolchainErrors } from "../toolchain/toolchain_errors.ts";
import { isObject, type Json, Problems } from "./manifest_problems.ts";

/**
 * A Quality Preset name: `@toyart/render`'s `QualityLevel`, repeated because tools/visual imports
 * no render code (`layering_scan_test.ts`); `visual_manifest_test.ts` keeps the two equal.
 */
export type QualityLevel = "low" | "medium" | "high" | "ultra";

/** Every Quality Preset name, low to ultra (`QUALITY_LEVELS` of `@toyart/render`). */
export const VISUAL_QUALITY_LEVELS: readonly QualityLevel[] = ["low", "medium", "high", "ultra"];

/** The sandbox reference Levels a visual case can capture (§13.1). */
export const VISUAL_LEVELS = ["referenceDiorama", "referenceStorybook"] as const;

/** The render time of frozen captures when the manifest names none, seconds (M21 §17.2). */
export const DEFAULT_FROZEN_TIME_S = 12.5;

/** apps/sandbox/baselines/manifest.json. Parsed and validated by parseVisualManifest (throws on any problem). */
export interface VisualManifest {
  readonly format: "toyart-visual-manifest";
  readonly version: 2;
  readonly capture: {
    readonly width: number;
    readonly height: number;
    readonly ticks: number;
    readonly deviceScaleFactor: number;
    /** Render time of `frozen` cases, seconds (default {@link DEFAULT_FROZEN_TIME_S}). */
    readonly frozenTimeS?: number;
  };
  /** Must equal apps/sandbox/e2e/browser_flags.ts and the installed Playwright version. */
  readonly browser: { readonly playwright: string; readonly flags: readonly string[] };
  readonly thresholds: DiffThresholds;
  /** Live shader stages after warm-up per Quality Preset. Lowering is free; raising needs a PR note. */
  readonly programBudget: Readonly<Record<QualityLevel, number>>;
  /** Draw calls on referenceDiorama (PERF-01: desktop 300; low is the mobile budget shape). */
  readonly drawCallBudget: { readonly low: number; readonly high: number };
  readonly backends: { readonly required: readonly string[] };
  readonly cases: readonly VisualCase[];
}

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
  readonly level: "referenceDiorama" | "referenceStorybook";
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
];
const KEBAB_CASE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SEMVER = /^\d+\.\d+\.\d+$/;

function readThresholds(value: unknown, path: string, problems: Problems, partial: boolean) {
  const object = problems.object(value, path, THRESHOLD_KEYS);
  for (const key of THRESHOLD_KEYS) {
    if (partial && object[key] === undefined) continue;
    problems.positive(object[key], `${path}.${key}`, false);
  }
  return object as unknown as DiffThresholds;
}

function readCase(value: unknown, path: string, problems: Problems): VisualCase {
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

function checkCases(cases: readonly VisualCase[], problems: Problems): void {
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

function readCapture(value: unknown, problems: Problems): void {
  const keys = ["width", "height", "ticks", "deviceScaleFactor"];
  const capture = problems.object(value, "capture", [...keys, "frozenTimeS"]);
  for (const key of keys) problems.positive(capture[key], `capture.${key}`, true);
  if (capture.frozenTimeS !== undefined) {
    problems.positive(capture.frozenTimeS, "capture.frozenTimeS", false);
  }
}

/**
 * Validate the parsed manifest JSON; throws an Error listing every problem, or TAE9723 for a
 * version 1 manifest.
 */
export function parseVisualManifest(json: unknown): VisualManifest {
  if (isObject(json) && json.version === 1) {
    throw toolchainErrors.visualManifestV1({ path: VISUAL_MANIFEST_PATH });
  }
  const problems = new Problems();
  const root = problems.object(json, "manifest", [
    "$schema",
    "format",
    "version",
    "capture",
    "browser",
    "thresholds",
    "programBudget",
    "drawCallBudget",
    "backends",
    "cases",
  ]);
  if (root.format !== "toyart-visual-manifest") {
    problems.add("format", `must be "toyart-visual-manifest"`);
  }
  if (root.version !== 2) problems.add("version", "must be 2");
  readCapture(root.capture, problems);
  const browser = problems.object(root.browser, "browser", ["playwright", "flags"]);
  if (typeof browser.playwright !== "string" || !SEMVER.test(browser.playwright)) {
    problems.add("browser.playwright", "must be an exact version like 1.63.0");
  }
  problems.strings(browser.flags, "browser.flags", true);
  readThresholds(root.thresholds, "thresholds", problems, false);
  const programs = problems.object(root.programBudget, "programBudget", VISUAL_QUALITY_LEVELS);
  for (const level of VISUAL_QUALITY_LEVELS) {
    problems.positive(programs[level], `programBudget.${level}`, true);
  }
  const draws = problems.object(root.drawCallBudget, "drawCallBudget", ["low", "high"]);
  for (const level of ["low", "high"]) {
    problems.positive(draws[level], `drawCallBudget.${level}`, true);
  }
  const backends = problems.object(root.backends, "backends", ["required"]);
  problems.strings(backends.required, "backends.required", false);
  let cases: VisualCase[] = [];
  if (!Array.isArray(root.cases) || root.cases.length === 0) {
    problems.add("cases", "must be a non-empty array");
  } else {
    cases = root.cases.map((item, index) => readCase(item, `cases[${index}]`, problems));
    checkCases(cases, problems);
  }
  if (problems.list.length > 0) {
    throw new Error(
      `Invalid visual manifest (${VISUAL_MANIFEST_PATH}):\n- ${problems.list.join("\n- ")}`,
    );
  }
  return root as unknown as VisualManifest;
}

/** The manifest thresholds with a case's own overrides applied. */
export function caseThresholds(manifest: VisualManifest, visualCase: VisualCase): DiffThresholds {
  return { ...manifest.thresholds, ...visualCase.thresholds };
}

/** The render time a `frozen` case is captured at, seconds. */
export function frozenTimeS(manifest: VisualManifest): number {
  return manifest.capture.frozenTimeS ?? DEFAULT_FROZEN_TIME_S;
}

/** Where the committed manifest lives, relative to the repository root. */
export const VISUAL_MANIFEST_PATH = "apps/sandbox/baselines/manifest.json";

/** Read and parse a manifest file. */
export async function readVisualManifest(path: string | URL): Promise<VisualManifest> {
  return parseVisualManifest(JSON.parse(await Deno.readTextFile(path)));
}
