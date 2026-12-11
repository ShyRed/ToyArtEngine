/**
 * The QA-04 baseline manifest, `apps/sandbox/baselines/manifest.json` (M03 contract §13.3, format
 * version 2 of the M21 contract §17.2): cases, capture settings, comparator thresholds, program
 * and draw-call budgets, the Playwright version and the Chromium flags. {@link parseVisualManifest}
 * validates it and throws one error that lists every problem; a version 1 manifest throws TAE9723
 * with the migration hint.
 *
 * Version 2 adds the `ultra` Quality (cases and `programBudget`), `capture.frozenTimeS`, and per
 * case `frozen`, `thresholdReason` (required with `thresholds`) and `waitFor`. Stream Q of M21 adds
 * the Look Target Levels and the Toy Figure crowd as case Levels and the optional case fields
 * `pending` (the case is listed but skipped until its Level exists), `viewpoint` (an Entity the
 * Player Character moves to before the capture) and `series` (captures compared pairwise by the
 * "no pop" rule); see the Implementation note in §17.2 of the M21 contract. M22 (§19.1) adds the
 * optional case object `ui`: the case captures a UI state as a page screenshot
 * (`visual_case_ui.ts`).
 *
 * @module
 */

import { toolchainErrors } from "../toolchain/toolchain_errors.ts";
import { isObject, Problems } from "./manifest_problems.ts";
import { uiCaseViewport } from "./visual_case_ui.ts";
import {
  checkCases,
  type DiffThresholds,
  type QualityLevel,
  readCase,
  readThresholds,
  VISUAL_QUALITY_LEVELS,
  type VisualCase,
} from "./visual_case.ts";

export {
  type DiffThresholds,
  type QualityLevel,
  VISUAL_LEVELS,
  VISUAL_QUALITY_LEVELS,
  type VisualCase,
  type VisualLevel,
} from "./visual_case.ts";
export {
  DEFAULT_UI_VIEWPORT,
  MOBILE_SAFE_AREA_INSETS,
  uiCaseQuery,
  uiCaseViewport,
  VISUAL_UI_SCREENS,
  type VisualCaseUi,
  type VisualUiScreen,
} from "./visual_case_ui.ts";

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

const SEMVER = /^\d+\.\d+\.\d+$/;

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
    checkCases(cases, root.thresholds, problems);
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

/** The cases of `series` in manifest order. */
export function seriesCases(manifest: VisualManifest, series: string): VisualCase[] {
  return manifest.cases.filter((item) => item.series === series);
}

/**
 * The image size of a case's capture: the manifest's capture size, or for a UI case (M22 §19.1)
 * its page viewport (a page screenshot at device scale 1).
 */
export function caseCaptureSize(
  manifest: VisualManifest,
  visualCase: VisualCase,
): { width: number; height: number } {
  if (visualCase.ui !== undefined) return uiCaseViewport(visualCase.ui);
  return { width: manifest.capture.width, height: manifest.capture.height };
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
