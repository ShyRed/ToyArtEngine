/**
 * The browser-free core of QA-04, `evaluateCase` (M03 contract §13.4), on synthetic images in a
 * temporary baselines folder: negative-control semantics (a control passes only when it differs,
 * and only as much as its bounds allow), when a missing baseline fails, the measured backend key
 * against `TOYART_VISUAL_REQUIRE`, the always-checked repeatability, and `--local` writing only
 * non-required keys.
 *
 * @module
 */

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { writePng } from "../../../tools/visual/png_encode.ts";
import { type RgbaImage, solidImage } from "../../../tools/visual/rgba_image.ts";
import type { VisualCase, VisualManifest } from "../../../tools/visual/visual_manifest.ts";
import type { VisualCaseReport, VisualProbeReport } from "../../../tools/visual/visual_report.ts";
import {
  type CaseCapture,
  evaluateCase,
  type EvaluateOptions,
  recordNewCases,
} from "./visual_runner.ts";

const REQUIRED_KEY = "webgl2-swiftshader-linux";
const LOCAL_KEY = "webgl2-swiftshader-windows";
const SIZE = 64;

const manifest: VisualManifest = {
  format: "toyart-visual-manifest",
  version: 2,
  capture: { width: SIZE, height: SIZE, ticks: 30, deviceScaleFactor: 1 },
  browser: { playwright: "1.63.0", flags: [] },
  thresholds: {
    pixelDeltaE: 0.035,
    maxDiffFraction: 0.003,
    maxTileFraction: 0.06,
    maxMeanDeltaE: 0.006,
  },
  programBudget: { low: 64, medium: 96, high: 128, ultra: 160 },
  drawCallBudget: { low: 120, high: 300 },
  backends: { required: [REQUIRED_KEY] },
  cases: [],
};

const base: VisualCase = { id: "base-high", level: "referenceDiorama", quality: "high" };
const control: VisualCase = {
  id: "negctl-change",
  level: "referenceDiorama",
  quality: "high",
  expect: "differs",
  against: "base-high",
};

const GREY = solidImage(SIZE, SIZE, [128, 128, 128]);

/** GREY with a dark square of `side` pixels in the top-left corner (a local change). */
function withSquare(side: number): RgbaImage {
  const rgba = GREY.rgba.slice();
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) rgba.set([20, 20, 30], (y * SIZE + x) * 4);
  }
  return { width: SIZE, height: SIZE, rgba };
}

function captureOf(actual: RgbaImage, extra: Partial<CaseCapture> = {}): CaseCapture {
  const probes: VisualProbeReport[] = [{
    name: "heroReadable",
    pass: true,
    value: 4.5,
    detail: "ok",
  }];
  return { actual, repeatable: true, programs: 1, drawCalls: 1, probes, badCodes: [], ...extra };
}

/** A temporary baselines folder with `base-high.png` for both keys, and an artifacts folder. */
async function folders(): Promise<Omit<EvaluateOptions, "writeLocal" | "requiredKeys">> {
  const root = await Deno.makeTempDir({ prefix: "toyart_visual_" });
  const baselinesDir = new URL(
    `file:///${root.replaceAll("\\", "/").replace(/^\//, "")}/baselines/`,
  );
  const outDir = new URL("../out/", baselinesDir);
  for (const key of [REQUIRED_KEY, LOCAL_KEY]) {
    await Deno.mkdir(new URL(`${key}/`, baselinesDir), { recursive: true });
    await writePng(new URL(`${key}/base-high.png`, baselinesDir), GREY);
  }
  return { baselinesDir, outDir };
}

Deno.test("a negative control passes only when it differs, and only within its bounds", async () => {
  const dirs = await folders();
  const options = { ...dirs, writeLocal: false, requiredKeys: [] };
  const same = await evaluateCase(manifest, control, LOCAL_KEY, captureOf(GREY), options);
  assertEquals(same.status, "fail");
  assertStringIncludes(same.failure ?? "", "comparator not sensitive");
  const changed = await evaluateCase(
    manifest,
    control,
    LOCAL_KEY,
    captureOf(withSquare(6)),
    options,
  );
  assertEquals([changed.status, changed.failure], ["differs-as-expected", null]);
  const bounded: VisualCase = { ...control, differsAtMost: { diffFraction: 0.05 } };
  const blank = solidImage(SIZE, SIZE, [255, 255, 255]); // a broken frame differs everywhere
  const broken = await evaluateCase(manifest, bounded, LOCAL_KEY, captureOf(blank), options);
  assertEquals(broken.status, "fail");
  assertStringIncludes(broken.failure ?? "", "differs too much");
  const probed: VisualCase = { ...control, probesPass: ["heroReadable"] };
  const unreadable = captureOf(withSquare(6), {
    probes: [{ name: "heroReadable", pass: false, value: 1.1, detail: "contrast 1.1" }],
  });
  const lost = await evaluateCase(manifest, probed, LOCAL_KEY, unreadable, options);
  assertStringIncludes(lost.failure ?? "", "heroReadable must still pass");
});

Deno.test("a missing required baseline is new (ADR 0130); repeatability is always checked", async () => {
  const dirs = await folders();
  const missing: VisualCase = { ...base, id: "new-case" };
  const ci = { ...dirs, writeLocal: false, requiredKeys: [REQUIRED_KEY] };
  const required = await evaluateCase(manifest, missing, REQUIRED_KEY, captureOf(GREY), ci);
  assertEquals([required.status, required.failure], ["new", null]);
  // A new case still has to capture the same twice and pass its probes.
  const unstable = await evaluateCase(
    manifest,
    missing,
    REQUIRED_KEY,
    captureOf(GREY, { repeatable: false }),
    ci,
  );
  assertEquals(unstable.status, "fail");
  assertStringIncludes(unstable.failure ?? "", "two deterministic captures differ");
  const unreadable = await evaluateCase(
    manifest,
    missing,
    REQUIRED_KEY,
    captureOf(GREY, {
      probes: [{ name: "heroReadable", pass: false, value: 0.1, detail: "contrast 0.1" }],
    }),
    ci,
  );
  assertEquals(unreadable.status, "fail");
  assertStringIncludes(unreadable.failure ?? "", "heroReadable: contrast 0.1");
  const optional = await evaluateCase(manifest, missing, LOCAL_KEY, captureOf(GREY), {
    ...dirs,
    writeLocal: false,
    requiredKeys: [],
  });
  assertEquals([optional.status, optional.failure], ["missing-baseline", null]);
  const shaky = await evaluateCase(
    manifest,
    missing,
    LOCAL_KEY,
    captureOf(GREY, { repeatable: false }),
    { ...dirs, writeLocal: false, requiredKeys: [] },
  );
  assertEquals(shaky.status, "fail");
  assertStringIncludes(shaky.failure ?? "", "two deterministic captures differ");
});

Deno.test("CI fails every case whose measured key is not a required one", async () => {
  const dirs = await folders();
  const report = await evaluateCase(manifest, base, "webgl2-unknown-linux", captureOf(GREY), {
    ...dirs,
    writeLocal: false,
    requiredKeys: [REQUIRED_KEY],
  });
  assertEquals(report.status, "fail");
  assertStringIncludes(report.failure ?? "", "is not one of TOYART_VISUAL_REQUIRE");
  const matched = await evaluateCase(manifest, base, REQUIRED_KEY, captureOf(GREY), {
    ...dirs,
    writeLocal: false,
    requiredKeys: [REQUIRED_KEY],
  });
  assertEquals([matched.status, matched.failure], ["pass", null]);
});

Deno.test("--local writes a missing baseline for a non-required key only", async () => {
  const dirs = await folders();
  const fresh: VisualCase = { ...base, id: "fresh-case" };
  const written = await evaluateCase(manifest, fresh, LOCAL_KEY, captureOf(GREY), {
    ...dirs,
    writeLocal: true,
    requiredKeys: [],
  });
  assertEquals(written.status, "baseline-written");
  const file = new URL(`local/${LOCAL_KEY}/fresh-case.png`, dirs.baselinesDir);
  assert((await Deno.stat(file)).isFile);
  const notWritten = await evaluateCase(manifest, fresh, REQUIRED_KEY, captureOf(GREY), {
    ...dirs,
    writeLocal: true,
    requiredKeys: [],
  });
  assertEquals(notWritten.status, "missing-baseline");
});

Deno.test("recordNewCases appends one visual-new.jsonl line per new case", async () => {
  const dir = await Deno.makeTempDir({ prefix: "visual-new-" });
  const report = (id: string, status: VisualCaseReport["status"]) =>
    ({ id, status }) as unknown as VisualCaseReport;
  await recordNewCases(REQUIRED_KEY, [report("a", "new"), report("b", "pass")], dir);
  await recordNewCases(REQUIRED_KEY, [report("c", "new")], dir);
  const lines = (await Deno.readTextFile(`${dir}/visual-new.jsonl`)).trim().split("\n");
  assertEquals(lines.map((line) => JSON.parse(line).case), ["a", "c"]);
  assertEquals(JSON.parse(lines[0]).key, REQUIRED_KEY);
});
