/**
 * The M21 rules of the QA-04 runner (M21 contract §17.2): frozen queries, pending skips, probes per
 * Level, the case filter and the pairwise "no pop" rule.
 *
 * @module
 */

import { assert, assertEquals, assertStringIncludes, assertThrows } from "@std/assert";
import { solidImage } from "../../../tools/visual/rgba_image.ts";
import {
  readVisualManifest,
  type VisualCase,
  type VisualManifest,
} from "../../../tools/visual/visual_manifest.ts";
import {
  caseQuery,
  caseReadyTimeoutMs,
  checkedProbeNames,
  filterVisualCases,
  needsReadabilityCapture,
  pendingNote,
  REFERENCE_CASE_READY_TIMEOUT_MS,
  seriesPopFailure,
  seriesPops,
  UI_OVERFLOW_PROBE,
} from "./visual_cases.ts";
import { LOOK_READY_TIMEOUT_MS } from "./look_checks.ts";

const manifest = await readVisualManifest(new URL("../baselines/manifest.json", import.meta.url));

function find(id: string): VisualCase {
  const found = manifest.cases.find((item) => item.id === id);
  if (found === undefined) throw new Error(`no case ${id}`);
  return found;
}

Deno.test("a frozen case freezes the page at capture.frozenTimeS; an M03 case does not", () => {
  const frozen = new URLSearchParams(caseQuery(manifest, find("look-village-high")));
  assertEquals(frozen.get("frozen"), "12.5");
  assertEquals(frozen.get("level"), "lookVillage");
  assertEquals(frozen.get("renderer"), "webgl2");
  assertEquals(frozen.get("paused"), "1");
  assertEquals(new URLSearchParams(caseQuery(manifest, find("diorama-low"))).get("frozen"), null);
});

Deno.test("every case that waits for generation gets the Look Target ready limit", () => {
  const generated = manifest.cases.filter((c) => c.waitFor === "generation");
  assert(generated.some((c) => c.id.startsWith("impostor-fade-series")));
  assert(generated.some((c) => c.id === "look-glade-high"));
  for (const item of generated) assertEquals(caseReadyTimeoutMs(item), LOOK_READY_TIMEOUT_MS);
  // The glade's cold warm-up alone took 158 s at `high` in SwiftShader (look_checks.ts).
  assert(LOOK_READY_TIMEOUT_MS > 158_000);
  assertEquals(caseReadyTimeoutMs(find("diorama-low")), REFERENCE_CASE_READY_TIMEOUT_MS);
  // ADR 0136: a hang guard about ten times the slowest reference open on CI (17 s).
  assert(REFERENCE_CASE_READY_TIMEOUT_MS >= 170_000);
});

Deno.test("a pending case is skipped with a message naming its Level and stream", () => {
  // Stream T removed every pending marker of the repository's manifest once its Level existed.
  assertEquals(manifest.cases.filter((c) => c.pending !== undefined), []);
  const note = pendingNote({ ...find("look-meadow-low"), pending: "M21 stream T" });
  assert(note !== null);
  assertStringIncludes(note, "lookMeadow");
  assertStringIncludes(note, "M21 stream T");
  assertEquals(pendingNote(find("diorama-low")), null);
});

Deno.test("only the reference Levels are held to the gear probe; the crowd has no hero", () => {
  assert(checkedProbeNames(find("diorama-high")).includes("gearReadable"));
  assertEquals(checkedProbeNames(find("look-glade-high")), ["noPureBlack", "heroReadable"]);
  assertEquals(checkedProbeNames(find("figure-crowd-high")), ["noPureBlack"]);
});

Deno.test("a viewpoint case checks noPureBlack only and skips the readability capture", () => {
  for (
    const id of ["look-glade-godrays-ultra", "mood-blend-zone-high", "look-village-pcss-ultra"]
  ) {
    assertEquals(checkedProbeNames(find(id)), ["noPureBlack"], id);
    assertEquals(needsReadabilityCapture(find(id)), false, id);
  }
  assertEquals(needsReadabilityCapture(find("figure-crowd-high")), false);
  assertEquals(needsReadabilityCapture(find("look-glade-high")), true);
  assertEquals(needsReadabilityCapture(find("negctl-environment-off")), true, "its probesPass");
  assertEquals(needsReadabilityCapture(find("storybook-low")), true);
});

Deno.test("TOYART_VISUAL_CASES picks cases by id and rejects an unknown id", () => {
  assertEquals(filterVisualCases(manifest.cases, undefined).length, manifest.cases.length);
  assertEquals(filterVisualCases(manifest.cases, " ").length, manifest.cases.length);
  assertEquals(
    filterVisualCases(manifest.cases, "look-village-low, diorama-low").map((c) => c.id),
    ["diorama-low", "look-village-low"],
  );
  assertThrows(() => filterVisualCases(manifest.cases, "look-nowhere-low"), Error, "look-nowhere");
});

function seriesManifest(): VisualManifest {
  const base = { level: "lookGlade", quality: "high", series: "fade" } as const;
  return {
    ...manifest,
    cases: [0, 1, 2].map((i) => ({ ...base, id: `fade-${i}` })),
  };
}

Deno.test("the no-pop rule passes a smooth series and names the case that pops", async () => {
  const smooth = new Map([
    ["fade-0", solidImage(64, 64, [100, 120, 90])],
    ["fade-1", solidImage(64, 64, [100, 120, 90])],
    ["fade-2", solidImage(64, 64, [100, 120, 91])],
  ]);
  assertEquals(await seriesPops(seriesManifest(), smooth), []);
  const popping = new Map(smooth);
  popping.set("fade-2", solidImage(64, 64, [200, 40, 40]));
  const pops = await seriesPops(seriesManifest(), popping);
  assertEquals(pops.map((pop) => [pop.id, pop.previous]), [["fade-2", "fade-1"]]);
  assertEquals(pops[0].limit, 2 * manifest.thresholds.maxMeanDeltaE);
  assertStringIncludes(seriesPopFailure(pops[0]), "pops against fade-1");
});

Deno.test("the no-pop rule skips missing captures and fails a size change", async () => {
  const gap = new Map([
    ["fade-0", solidImage(64, 64, [100, 120, 90])],
    ["fade-2", solidImage(32, 32, [100, 120, 90])],
  ]);
  const pops = await seriesPops(seriesManifest(), gap);
  assertEquals(pops.map((pop) => [pop.id, pop.previous]), [["fade-2", "fade-0"]]);
});

Deno.test("M22 §19.1: a UI case sets ui=1, its locale and frozen time, and checks the overflow probe", () => {
  const qps = new URLSearchParams(caseQuery(manifest, find("ui-settings-qps")));
  assertEquals([qps.get("ui"), qps.get("locale"), qps.get("frozen")], ["1", "qps", "12.5"]);
  assertEquals([qps.get("level"), qps.get("quality")], ["referenceDiorama", "medium"]);
  const plain = new URLSearchParams(caseQuery(manifest, find("ui-hud-100")));
  assertEquals([plain.get("ui"), plain.get("locale")], ["1", null]);
  assertEquals(new URLSearchParams(caseQuery(manifest, find("diorama-low"))).get("ui"), "0");
  assertEquals(checkedProbeNames(find("ui-editor-dark-1280")), [UI_OVERFLOW_PROBE]);
  assert(!needsReadabilityCapture(find("ui-title-200")));
});
