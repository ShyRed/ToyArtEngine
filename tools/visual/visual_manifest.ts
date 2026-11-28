/**
 * The QA-04 baseline manifest, `apps/sandbox/baselines/manifest.json` (M03 contract §13.3): cases,
 * capture settings, comparator thresholds, program and draw-call budgets, the Playwright version
 * and the Chromium flags. {@link parseVisualManifest} validates it and throws one error that lists
 * every problem.
 *
 * @module
 */

/** A Quality Preset name (the same union as `@toyart/render`'s `QualityLevel`; tools/visual imports no render code). */
export type QualityLevel = "low" | "medium" | "high";

/** Every Quality Preset name, low to high. */
export const VISUAL_QUALITY_LEVELS: readonly QualityLevel[] = ["low", "medium", "high"];

/** The sandbox reference Levels a visual case can capture (§13.1). */
export const VISUAL_LEVELS = ["referenceDiorama", "referenceStorybook"] as const;

/** apps/sandbox/baselines/manifest.json. Parsed and validated by parseVisualManifest (throws on any problem). */
export interface VisualManifest {
  readonly format: "toyart-visual-manifest";
  readonly version: 1;
  readonly capture: {
    readonly width: number;
    readonly height: number;
    readonly ticks: number;
    readonly deviceScaleFactor: number;
  };
  /** Must equal apps/sandbox/e2e/browser_flags.ts and the installed Playwright version. */
  readonly browser: { readonly playwright: string; readonly flags: readonly string[] };
  readonly thresholds: DiffThresholds;
  /** Live shader stages after warm-up per Quality Preset. Lowering is free; raising needs a PR note. */
  readonly programBudget: { readonly low: number; readonly medium: number; readonly high: number };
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
  readonly thresholds?: Partial<DiffThresholds>;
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
const KEBAB_CASE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SEMVER = /^\d+\.\d+\.\d+$/;

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Collects problems while reading the manifest. */
class Problems {
  readonly list: string[] = [];
  add(path: string, message: string): void {
    this.list.push(`${path}: ${message}`);
  }
  object(value: unknown, path: string, keys: readonly string[]): Json {
    if (!isObject(value)) {
      this.add(path, "must be an object");
      return {};
    }
    for (const key of Object.keys(value)) {
      if (!keys.includes(key)) this.add(`${path}.${key}`, "unknown key");
    }
    return value;
  }
  positive(value: unknown, path: string, integer: boolean): number {
    const ok = typeof value === "number" && Number.isFinite(value) && value > 0 &&
      (!integer || Number.isInteger(value));
    if (!ok) this.add(path, `must be a positive ${integer ? "integer" : "number"}`);
    return value as number;
  }
  strings(value: unknown, path: string, nonEmpty: boolean): readonly string[] {
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
      this.add(path, "must be an array of strings");
      return [];
    }
    if (nonEmpty && value.length === 0) this.add(path, "must not be empty");
    return value as string[];
  }
}

function readThresholds(value: unknown, path: string, problems: Problems, partial: boolean) {
  const object = problems.object(value, path, THRESHOLD_KEYS);
  for (const key of THRESHOLD_KEYS) {
    if (partial && object[key] === undefined) continue;
    problems.positive(object[key], `${path}.${key}`, false);
  }
  return object as unknown as DiffThresholds;
}

function readCase(value: unknown, path: string, problems: Problems): VisualCase {
  const object = problems.object(value, path, [
    "id",
    "level",
    "quality",
    "style",
    "expect",
    "against",
    "thresholds",
    "differsAtMost",
    "probesPass",
  ]);
  if (typeof object.id !== "string" || !KEBAB_CASE.test(object.id)) {
    problems.add(`${path}.id`, "must be a kebab-case string");
  }
  if (!(VISUAL_LEVELS as readonly unknown[]).includes(object.level)) {
    problems.add(`${path}.level`, `must be one of ${VISUAL_LEVELS.join(", ")}`);
  }
  if (!(VISUAL_QUALITY_LEVELS as readonly unknown[]).includes(object.quality)) {
    problems.add(`${path}.quality`, `must be one of ${VISUAL_QUALITY_LEVELS.join(", ")}`);
  }
  if (object.expect !== undefined && object.expect !== "match" && object.expect !== "differs") {
    problems.add(`${path}.expect`, `must be "match" or "differs"`);
  }
  if (object.expect === "differs" && typeof object.against !== "string") {
    problems.add(`${path}.against`, `is required when expect is "differs"`);
  }
  if (object.expect !== "differs" && object.against !== undefined) {
    problems.add(`${path}.against`, `is only allowed when expect is "differs"`);
  }
  if (object.thresholds !== undefined) {
    readThresholds(object.thresholds, `${path}.thresholds`, problems, true);
  }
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
  return object as unknown as VisualCase;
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

/** Validate the parsed manifest JSON; throws an Error listing every problem. */
export function parseVisualManifest(json: unknown): VisualManifest {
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
  if (root.version !== 1) problems.add("version", "must be 1");
  const capture = problems.object(root.capture, "capture", [
    "width",
    "height",
    "ticks",
    "deviceScaleFactor",
  ]);
  for (const key of ["width", "height", "ticks", "deviceScaleFactor"]) {
    problems.positive(capture[key], `capture.${key}`, true);
  }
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
      `Invalid visual manifest (apps/sandbox/baselines/manifest.json):\n- ${
        problems.list.join("\n- ")
      }`,
    );
  }
  return root as unknown as VisualManifest;
}

/** The manifest thresholds with a case's own overrides applied. */
export function caseThresholds(manifest: VisualManifest, visualCase: VisualCase): DiffThresholds {
  return { ...manifest.thresholds, ...visualCase.thresholds };
}

/** Where the committed manifest lives, relative to the repository root. */
export const VISUAL_MANIFEST_PATH = "apps/sandbox/baselines/manifest.json";

/** Read and parse a manifest file. */
export async function readVisualManifest(path: string | URL): Promise<VisualManifest> {
  return parseVisualManifest(JSON.parse(await Deno.readTextFile(path)));
}
