/**
 * The QA-04 runner's steps that do not touch the browser (M03 contract §13.4): browser-setup
 * checks, baseline lookup, comparison with negative-control semantics, budgets and artifacts.
 * `visual.e2e.ts` drives the browser and calls these. Not a test file.
 *
 * @module
 */

import { compareImages, type DiffResult } from "../../../tools/visual/compare_images.ts";
import { compareStrip, diffImage } from "../../../tools/visual/diff_image.ts";
import { readPng } from "../../../tools/visual/png_decode.ts";
import { writePng } from "../../../tools/visual/png_encode.ts";
import type { RgbaImage } from "../../../tools/visual/rgba_image.ts";
import {
  caseThresholds,
  type VisualCase,
  type VisualManifest,
} from "../../../tools/visual/visual_manifest.ts";
import {
  LOGGED_CODES_FAILURE,
  NON_REPEATABLE_FAILURE,
  UNREQUIRED_KEY_FAILURE,
  type VisualCaseReport,
  type VisualProbeReport,
} from "../../../tools/visual/visual_report.ts";
import { e2eReportDir, e2eShard } from "./report_dir.ts";

/** The repository root. */
export const REPO_ROOT = new URL("../../../", import.meta.url);
/** apps/sandbox/baselines/. */
export const BASELINES_DIR = new URL("apps/sandbox/baselines/", REPO_ROOT);
/** apps/sandbox/e2e/out/visual/. */
export const VISUAL_OUT_DIR = new URL("apps/sandbox/e2e/out/visual/", REPO_ROOT);

/** The message of U12. */
export const BROWSER_SETUP_CHANGED =
  "browser setup changed: regenerate baselines (apps/sandbox/baselines/README.md)";

/** The installed Playwright version (node_modules/playwright/package.json). */
export async function installedPlaywrightVersion(): Promise<string> {
  const url = new URL("node_modules/playwright/package.json", REPO_ROOT);
  return JSON.parse(await Deno.readTextFile(url)).version;
}

/** Step 1: the manifest's flags and Playwright version must equal the pinned ones (U12). */
export function browserSetupProblems(
  manifest: VisualManifest,
  flags: readonly string[],
  playwright: string,
): string[] {
  const problems: string[] = [];
  if (JSON.stringify(manifest.browser.flags) !== JSON.stringify(flags)) {
    problems.push(
      `flags ${JSON.stringify(flags)} differ from the manifest's ${
        JSON.stringify(manifest.browser.flags)
      }`,
    );
  }
  if (manifest.browser.playwright !== playwright) {
    problems.push(
      `Playwright ${playwright} differs from the manifest's ${manifest.browser.playwright}`,
    );
  }
  return problems;
}

/** One part of the cases when CI splits the visual run over parallel jobs: part `index` of `count`. */
export interface VisualShard {
  /** 1-based. */
  readonly index: number;
  readonly count: number;
}

/**
 * `TOYART_VISUAL_SHARD=<index>/<count>` (for example `2/3`); null when unset or empty (all cases).
 * Throws on anything else, so a CI typo cannot silently skip cases.
 */
export function parseVisualShard(value: string | undefined): VisualShard | null {
  if (value === undefined || value.trim() === "") return null;
  const match = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(value);
  const index = match === null ? NaN : Number(match[1]);
  const count = match === null ? NaN : Number(match[2]);
  if (!(count >= 1 && index >= 1 && index <= count)) {
    throw new Error(
      `TOYART_VISUAL_SHARD must be <index>/<count> with 1 <= index <= count, got "${value}"`,
    );
  }
  return { index, count };
}

/**
 * The cases of one shard: every `count`-th case starting at `index`, in manifest order (round
 * robin, so each shard gets a mix of cheap `low` and costly `high` cases). All cases without a shard.
 * The shards of one count partition the cases.
 */
export function shardCases<T>(cases: readonly T[], shard: VisualShard | null): T[] {
  if (shard === null) return [...cases];
  return cases.filter((_, position) => position % shard.count === shard.index - 1);
}

/** `${backend}-${adapter}-${os}` (§13.3). */
export function backendKey(backend: string, adapter: string, os: string = Deno.build.os): string {
  return `${backend}-${adapter}-${os}`;
}

/** Where a baseline is looked up: committed first, then local. */
export function baselineUrls(key: string, id: string, baselinesDir: URL = BASELINES_DIR): URL[] {
  return [
    new URL(`${key}/${id}.png`, baselinesDir),
    new URL(`local/${key}/${id}.png`, baselinesDir),
  ];
}

/** The baseline image of `id` for `key`, or null when neither file exists. */
export async function readBaseline(
  key: string,
  id: string,
  baselinesDir: URL = BASELINES_DIR,
): Promise<RgbaImage | null> {
  for (const url of baselineUrls(key, id, baselinesDir)) {
    try {
      return await readPng(url);
    } catch (error) {
      if (!(error instanceof Deno.errors.NotFound)) throw error;
    }
  }
  return null;
}

/** The backend keys `TOYART_VISUAL_REQUIRE` lists (comma-separated; empty when unset). */
export function requiredKeysFromEnv(): string[] {
  return (Deno.env.get("TOYART_VISUAL_REQUIRE") ?? "").split(",").map((s) => s.trim())
    .filter((s) => s !== "");
}

/** Is a missing baseline a failure for this key (CI: `TOYART_VISUAL_REQUIRE` lists it)? */
export function baselineRequired(
  manifest: VisualManifest,
  key: string,
  requiredKeys: readonly string[] = requiredKeysFromEnv(),
): boolean {
  return manifest.backends.required.includes(key) && requiredKeys.includes(key);
}

/**
 * When `TOYART_VISUAL_REQUIRE` lists keys (CI), the measured backend key must be one of them: an
 * adapter string that classifies differently (or a backend fallback) would otherwise find no
 * baseline and pass every case without a single comparison.
 */
export function measuredKeyProblem(key: string, requiredKeys: readonly string[]): string | null {
  if (requiredKeys.length === 0 || requiredKeys.includes(key)) return null;
  return `backend key ${key} ${UNREQUIRED_KEY_FAILURE} (${requiredKeys.join(", ")})`;
}

/** Where {@link evaluateCase} reads baselines and writes artifacts, and which keys are required. */
export interface EvaluateOptions {
  /** `--local`: write a missing local baseline of a non-required key. */
  readonly writeLocal: boolean;
  /** Default: apps/sandbox/baselines/. */
  readonly baselinesDir?: URL;
  /** Default: apps/sandbox/e2e/out/visual/. */
  readonly outDir?: URL;
  /** Default: {@link requiredKeysFromEnv}. */
  readonly requiredKeys?: readonly string[];
}

/**
 * Upper bounds of a negative control (`differsAtMost`, `probesPass`): its difference must be the
 * intended local change, not a blank canvas, a failed setStyle or a wrong camera.
 */
export function negativeControlProblems(
  visualCase: VisualCase,
  result: Pick<DiffResult, "diffFraction" | "meanDeltaE">,
  capture: Pick<CaseCapture, "probes">,
): string[] {
  const problems: string[] = [];
  const bounds = visualCase.differsAtMost;
  if (bounds?.diffFraction !== undefined && result.diffFraction > bounds.diffFraction) {
    problems.push(
      `differs too much: diffFraction ${result.diffFraction.toFixed(4)} > ${bounds.diffFraction}`,
    );
  }
  if (bounds?.meanDeltaE !== undefined && result.meanDeltaE > bounds.meanDeltaE) {
    problems.push(
      `differs too much: meanDeltaE ${result.meanDeltaE.toFixed(4)} > ${bounds.meanDeltaE}`,
    );
  }
  for (const name of visualCase.probesPass ?? []) {
    const probe = capture.probes.find((item) => item.name === name);
    if (probe === undefined) problems.push(`${name}: no such probe`);
    else if (!probe.pass) problems.push(`${name} must still pass: ${probe.detail}`);
  }
  return problems;
}

/** What one case measured in the browser. */
export interface CaseCapture {
  readonly actual: RgbaImage;
  /** False when the two deterministic captures were not byte-identical. */
  readonly repeatable: boolean;
  readonly programs: number;
  readonly drawCalls: number;
  readonly probes: readonly VisualProbeReport[];
  /** Codes logged by the page that fail a case (errors, TAE2013, TAE2023). */
  readonly badCodes: readonly string[];
}

/** The STY-13 reference Levels, whose live shader stages the manifest's `programBudget` caps. */
export const PROGRAM_BUDGET_LEVELS: readonly string[] = ["referenceDiorama", "referenceStorybook"];

/**
 * Budget problems of a `match` case (step 10). `programBudget` caps the live shader stages
 * (`renderInfo().programs`) of the reference Levels (M03 §0 "Graph count": per reference Level);
 * every other case is held to its Quality's pipeline budget by TAE2023 (M21 §9.2), which fails
 * the case through its logged codes ({@link CaseCapture.badCodes}).
 */
export function budgetProblems(
  manifest: VisualManifest,
  visualCase: VisualCase,
  capture: CaseCapture,
): string[] {
  const problems: string[] = [];
  const programs = manifest.programBudget[visualCase.quality];
  if (PROGRAM_BUDGET_LEVELS.includes(visualCase.level) && capture.programs > programs) {
    problems.push(`programs ${capture.programs} > budget ${programs}`);
  }
  if (visualCase.level === "referenceDiorama" && !visualCase.style) {
    const draws = visualCase.quality === "high"
      ? manifest.drawCallBudget.high
      : visualCase.quality === "low"
      ? manifest.drawCallBudget.low
      : null;
    if (draws !== null && capture.drawCalls > draws) {
      problems.push(`draw calls ${capture.drawCalls} > budget ${draws}`);
    }
  }
  return problems;
}

/** Write expected, actual, diff and compare PNGs of a case. */
async function writeArtifacts(
  outDir: URL,
  key: string,
  id: string,
  actual: RgbaImage,
  expected: RgbaImage | null,
  result: DiffResult | null,
  manifest: VisualManifest,
  visualCase: VisualCase,
): Promise<void> {
  const dir = new URL(`${key}/${id}/`, outDir);
  await Deno.mkdir(dir, { recursive: true });
  await writePng(new URL("actual.png", dir), actual);
  if (expected === null || result === null) return;
  await writePng(new URL("expected.png", dir), expected);
  if (result.failure === "size") return;
  const diff = diffImage(expected, result, caseThresholds(manifest, visualCase));
  await writePng(new URL("diff.png", dir), diff);
  await writePng(new URL("compare.png", dir), compareStrip(expected, actual, diff));
}

/**
 * Steps 7–9 and 11 for one case: find the expected image (its own baseline, or the `against`
 * case's baseline for a negative control), compare, apply `expect`, write the artifacts and return
 * the report entry. Probes, budgets and logged codes fail a `match` case once it is compared; a
 * negative control must also stay within its `differsAtMost` bounds and pass its `probesPass`.
 * Every case fails when the measured key is not a required one (CI, {@link measuredKeyProblem}).
 */
export async function evaluateCase(
  manifest: VisualManifest,
  visualCase: VisualCase,
  key: string,
  capture: CaseCapture,
  options: EvaluateOptions,
): Promise<VisualCaseReport> {
  const baselinesDir = options.baselinesDir ?? BASELINES_DIR;
  const outDir = options.outDir ?? VISUAL_OUT_DIR;
  const requiredKeys = options.requiredKeys ?? requiredKeysFromEnv();
  const expect = visualCase.expect ?? "match";
  const baselineId = expect === "differs" ? visualCase.against! : visualCase.id;
  let expected = await readBaseline(key, baselineId, baselinesDir);
  const base = {
    id: visualCase.id,
    expect,
    programs: capture.programs,
    drawCalls: capture.drawCalls,
    probes: capture.probes,
  };
  const empty = {
    exact: null,
    diffFraction: null,
    maxTileFraction: null,
    worstTile: null,
    meanDeltaE: null,
    maxDeltaE: null,
  };
  let written = false;
  if (
    expected === null && options.writeLocal && expect === "match" &&
    !manifest.backends.required.includes(key)
  ) {
    const local = new URL(`local/${key}/${visualCase.id}.png`, baselinesDir);
    await Deno.mkdir(new URL("./", local), { recursive: true });
    await writePng(local, capture.actual);
    expected = capture.actual;
    written = true;
  }
  // Checked on every case, compared or not: repeatable captures (U12) and an empty guard log (U3).
  const always: string[] = [];
  if (!capture.repeatable) always.push(NON_REPEATABLE_FAILURE);
  if (capture.badCodes.length > 0) {
    always.push(`${LOGGED_CODES_FAILURE}${capture.badCodes.join(", ")}`);
  }
  const keyProblem = measuredKeyProblem(key, requiredKeys);
  if (keyProblem !== null) always.push(keyProblem);
  if (expected === null) {
    await writeArtifacts(
      outDir,
      key,
      visualCase.id,
      capture.actual,
      null,
      null,
      manifest,
      visualCase,
    );
    if (baselineRequired(manifest, key, requiredKeys)) {
      // ADR 0130: a required case without a baseline is "new", not failed, when it captures the
      // same twice and its budgets and probes hold; the Accept visual baselines workflow then
      // commits its actual.png. Only what a baseline would decide is left unchecked.
      if (expect === "match") {
        always.push(...budgetProblems(manifest, visualCase, capture));
        for (const probe of capture.probes) {
          if (!probe.pass) always.push(`${probe.name}: ${probe.detail}`);
        }
      }
      const failure = always.length === 0 ? null : always.join("; ");
      return { ...base, ...empty, status: failure === null ? "new" : "fail", failure };
    }
    const failure = always.length === 0 ? null : always.join("; ");
    return { ...base, ...empty, status: failure === null ? "missing-baseline" : "fail", failure };
  }
  const result = await compareImages(
    expected,
    capture.actual,
    caseThresholds(manifest, visualCase),
  );
  await writeArtifacts(
    outDir,
    key,
    visualCase.id,
    capture.actual,
    expected,
    result,
    manifest,
    visualCase,
  );
  const numbers = {
    exact: result.exact,
    diffFraction: result.diffFraction,
    maxTileFraction: result.maxTileFraction,
    worstTile: result.worstTile,
    meanDeltaE: result.meanDeltaE,
    maxDeltaE: result.maxDeltaE,
  };
  const problems: string[] = [...always];
  if (expect === "differs") {
    if (result.pass) {
      problems.push(`comparator not sensitive: ${visualCase.id} matched ${baselineId}`);
    }
    problems.push(...negativeControlProblems(visualCase, result, capture));
    const failure = problems.length === 0 ? null : problems.join("; ");
    return {
      ...base,
      ...numbers,
      status: failure === null ? "differs-as-expected" : "fail",
      failure,
    };
  }
  if (!result.pass) problems.push(`comparison failed (${result.failure})`);
  problems.push(...budgetProblems(manifest, visualCase, capture));
  for (const probe of capture.probes) {
    if (!probe.pass) problems.push(`${probe.name}: ${probe.detail}`);
  }
  const failure = problems.length === 0 ? null : problems.join("; ");
  const status = failure !== null ? "fail" : written ? "baseline-written" : "pass";
  return { ...base, ...numbers, status, failure };
}

/** The record file of new visual cases inside the e2e report folder (ADR 0130). */
export const VISUAL_NEW_FILE = "visual-new.jsonl";

/**
 * Append one `visual-new.jsonl` line (`{"case","key","shard"}`) per case of status `new` to the
 * e2e report folder, for the CI Failure Report and the Accept visual baselines workflow.
 */
export async function recordNewCases(
  key: string,
  cases: readonly VisualCaseReport[],
  reportDir: string = e2eReportDir(),
): Promise<void> {
  const added = cases.filter((item) => item.status === "new");
  if (added.length === 0) return;
  await Deno.mkdir(reportDir, { recursive: true });
  const lines = added.map((item) =>
    `${JSON.stringify({ case: item.id, key, shard: e2eShard() })}\n`
  );
  await Deno.writeTextFile(`${reportDir}/${VISUAL_NEW_FILE}`, lines.join(""), { append: true });
}

/**
 * What a failing QA-04 case does (M24 §7.4, ADR 0133): `fail` (the default) fails the run;
 * `report` records it (report.json, the diff artifacts, a log line) and passes, for a run on
 * another renderer (the `renderer: llvmpipe` dispatch of `ci.yml`) whose pixels no baseline holds.
 */
export type VisualCompareMode = "fail" | "report";

/** `TOYART_VISUAL_COMPARE`: `report`, else (unset, empty or `fail`) `fail`; throws on a typo. */
export function visualCompareMode(
  value: string | undefined = Deno.env.get("TOYART_VISUAL_COMPARE"),
): VisualCompareMode {
  const mode = (value ?? "").trim();
  if (mode === "" || mode === "fail") return "fail";
  if (mode === "report") return "report";
  throw new Error(`TOYART_VISUAL_COMPARE="${value}" must be "fail", "report" or unset`);
}

/**
 * The failed cases that fail the run: all of them in `fail` mode; none in `report` mode, which
 * logs each one instead (its numbers and images stay in report.json and the artifacts).
 */
export function gatingFailures(
  cases: readonly VisualCaseReport[],
  mode: VisualCompareMode = visualCompareMode(),
): VisualCaseReport[] {
  const failed = cases.filter((item) => item.status === "fail");
  if (mode === "fail") return failed;
  for (const item of failed) {
    console.log(`visual case reported (TOYART_VISUAL_COMPARE=report): ${item.id}: ${item.failure}`);
  }
  return [];
}
