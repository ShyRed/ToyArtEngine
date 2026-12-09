/**
 * The M21 rules of the QA-04 runner (M21 contract §17.2): frozen queries, pending skips, probes per
 * Level, series-preserving shards and the pairwise "no pop" rule.
 *
 * @module
 */

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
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
  pendingNote,
  REFERENCE_CASE_READY_TIMEOUT_MS,
  seriesPopFailure,
  seriesPops,
  shardVisualCases,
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
  assert(checkedProbeNames("referenceDiorama").includes("gearReadable"));
  assertEquals(checkedProbeNames("lookGlade"), ["noPureBlack", "heroReadable"]);
  assertEquals(checkedProbeNames("toyFigureCrowd"), ["noPureBlack"]);
});

Deno.test("visual shards partition the cases and keep a series in one shard", () => {
  for (const count of [1, 3, 5, 7]) {
    const shards = Array.from(
      { length: count },
      (_, i) => shardVisualCases(manifest.cases, { index: i + 1, count }),
    );
    assertEquals(
      shards.flat().map((item) => item.id).sort(),
      manifest.cases.map((item) => item.id).sort(),
      `count ${count}`,
    );
    const holding = shards.filter((cases) => cases.some((c) => c.series === "impostor-fade"));
    assertEquals(holding.length, 1, `count ${count}: one shard holds the series`);
    assertEquals(holding[0].filter((c) => c.series === "impostor-fade").length, 4);
  }
  assertEquals(shardVisualCases(manifest.cases, null).length, manifest.cases.length);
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
