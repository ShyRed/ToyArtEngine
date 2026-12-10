/**
 * `deno task visual:accept` (M03 contract §13.4): copies only the `match` cases of the required
 * backend key from a downloaded artifact, refuses other keys and reports missing files.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { acceptBaselines } from "./accept_baselines.ts";
import { encodePng } from "./png_encode.ts";
import { solidImage } from "./rgba_image.ts";
import { caseCaptureSize, parseVisualManifest } from "./visual_manifest.ts";
import type { VisualReport } from "./visual_report.ts";

const manifest = parseVisualManifest(
  JSON.parse(
    await Deno.readTextFile(new URL("../../apps/sandbox/baselines/manifest.json", import.meta.url)),
  ),
);

/** The manifest's `expect: "match"` cases: the ones accept copies. */
const MATCH_CASES = manifest.cases.filter((item) => (item.expect ?? "match") === "match").length;

/** A fake artifact folder: report.json plus an actual.png for every case of `key`. */
async function makeArtifact(
  key: string,
  skip: readonly string[] = [],
  failures: Readonly<Record<string, string>> = {},
  unreported: readonly string[] = [],
): Promise<string> {
  const dir = await Deno.makeTempDir({ prefix: "toyart_visual_artifact_" });
  for (const item of manifest.cases) {
    if (skip.includes(item.id)) continue;
    // A UI case (M22 §19.1) captures its page viewport; every other case the manifest size.
    const size = caseCaptureSize(manifest, item);
    const png = await encodePng(solidImage(size.width, size.height, [200, 180, 160]));
    await Deno.mkdir(`${dir}/${key}/${item.id}`, { recursive: true });
    await Deno.writeFile(`${dir}/${key}/${item.id}/actual.png`, png);
  }
  const report: VisualReport = {
    backendKey: key,
    three: "0.187.0",
    detailRecipeVersions: {},
    cases: manifest.cases.filter((item) => !unreported.includes(item.id)).map((item) => ({
      id: item.id,
      expect: item.expect ?? "match",
      status: failures[item.id] === undefined ? "missing-baseline" : "fail",
      exact: null,
      diffFraction: null,
      maxTileFraction: null,
      worstTile: null,
      meanDeltaE: null,
      maxDeltaE: null,
      failure: failures[item.id] ?? null,
      programs: 0,
      drawCalls: 0,
      probes: [],
    })),
  };
  await Deno.writeTextFile(`${dir}/report.json`, JSON.stringify(report));
  return dir;
}

async function listPngs(dir: string): Promise<string[]> {
  const names: string[] = [];
  for await (const entry of Deno.readDir(dir)) names.push(entry.name);
  return names.sort();
}

Deno.test("accept copies the actual PNG of every match case of the required key, nothing else", async () => {
  const artifact = await makeArtifact("webgl2-swiftshader-linux");
  const baselines = await Deno.makeTempDir({ prefix: "toyart_baselines_" });
  try {
    const result = await acceptBaselines({
      artifactDirs: [artifact],
      baselinesDir: baselines,
      manifest,
    });
    const expected = manifest.cases
      .filter((item) => (item.expect ?? "match") === "match" && item.pending === undefined)
      .map((item) => `${item.id}.png`)
      .sort();
    assertEquals(await listPngs(`${baselines}/webgl2-swiftshader-linux`), expected);
    assertEquals(result.copied.length, MATCH_CASES);
    assert(result.copied.some((file) => file.includes("look-meadow-high")), "Look Targets exist");
    assertEquals(result.summary.split("\n")[0], "backend webgl2-swiftshader-linux, three 0.187.0");
  } finally {
    await Deno.remove(artifact, { recursive: true });
    await Deno.remove(baselines, { recursive: true });
  }
});

Deno.test("accept refuses an artifact of another backend key", async () => {
  const artifact = await makeArtifact("webgpu-gpu-windows");
  const baselines = await Deno.makeTempDir({ prefix: "toyart_baselines_" });
  try {
    await assertRejects(
      () => acceptBaselines({ artifactDirs: [artifact], baselinesDir: baselines, manifest }),
      Error,
      'refuses backend key "webgpu-gpu-windows"',
    );
    assertEquals(await listPngs(baselines), []);
  } finally {
    await Deno.remove(artifact, { recursive: true });
    await Deno.remove(baselines, { recursive: true });
  }
});

Deno.test("accept names missing actual PNGs and writes nothing", async () => {
  const artifact = await makeArtifact("webgl2-swiftshader-linux", ["storybook-high"]);
  const baselines = await Deno.makeTempDir({ prefix: "toyart_baselines_" });
  try {
    await assertRejects(
      () => acceptBaselines({ artifactDirs: [artifact], baselinesDir: baselines, manifest }),
      Error,
      "storybook-high/actual.png",
    );
    assertEquals(await listPngs(baselines), []);
  } finally {
    await Deno.remove(artifact, { recursive: true });
    await Deno.remove(baselines, { recursive: true });
  }
});

Deno.test("accept skips a pending case: its Level does not exist, so it has no capture", async () => {
  const pending = {
    ...manifest,
    cases: manifest.cases.map((item) =>
      item.id === "look-meadow-high" ? { ...item, pending: "a later stream" } : item
    ),
  };
  const artifact = await makeArtifact("webgl2-swiftshader-linux", ["look-meadow-high"]);
  const baselines = await Deno.makeTempDir({ prefix: "toyart_baselines_" });
  try {
    const result = await acceptBaselines({
      artifactDirs: [artifact],
      baselinesDir: baselines,
      manifest: pending,
    });
    assertEquals(result.copied.length, MATCH_CASES - 1);
    assert(!result.copied.some((file) => file.includes("look-meadow-high")));
  } finally {
    await Deno.remove(artifact, { recursive: true });
    await Deno.remove(baselines, { recursive: true });
  }
});

Deno.test("accept refuses unusable or unreported captures unless forced; look changes are fine", async () => {
  const artifact = await makeArtifact(
    "webgl2-swiftshader-linux",
    [],
    {
      "diorama-low": "the two deterministic captures differ",
      "diorama-medium": "logged TAE2013",
      "diorama-high": "comparison failed (tile); gearReadable: contrast 2.1",
    },
    ["storybook-low"],
  );
  const baselines = await Deno.makeTempDir({ prefix: "toyart_baselines_" });
  try {
    const error = await assertRejects(
      () => acceptBaselines({ artifactDirs: [artifact], baselinesDir: baselines, manifest }),
      Error,
      "refuses unusable captures",
    );
    for (const text of ["diorama-low:", "diorama-medium:", "storybook-low: not in report.json"]) {
      assert(error.message.includes(text), text);
    }
    assert(!error.message.includes("diorama-high"), "a look change is accepted");
    assertEquals(await listPngs(baselines), []);
    const forced = await acceptBaselines({
      artifactDirs: [artifact],
      baselinesDir: baselines,
      manifest,
      force: true,
    });
    assertEquals(forced.copied.length, MATCH_CASES);
  } finally {
    await Deno.remove(artifact, { recursive: true });
    await Deno.remove(baselines, { recursive: true });
  }
});

Deno.test("accept merges the artifacts of a sharded CI run, one case from each folder", async () => {
  const ids = manifest.cases.map((item) => item.id);
  const firstHalf = ids.filter((_, position) => position % 2 === 0);
  const secondHalf = ids.filter((_, position) => position % 2 === 1);
  const key = "webgl2-swiftshader-linux";
  const shardA = await makeArtifact(key, secondHalf, {}, secondHalf);
  const shardB = await makeArtifact(key, firstHalf, {}, firstHalf);
  const baselines = await Deno.makeTempDir({ prefix: "toyart_baselines_" });
  try {
    const result = await acceptBaselines({
      artifactDirs: [shardA, shardB],
      baselinesDir: baselines,
      manifest,
    });
    assertEquals(result.copied.length, MATCH_CASES);
    // Every case appears once in the merged summary.
    assertEquals(result.summary.split("\n").length, 1 + ids.length);
    // One shard alone lacks cases: refused, nothing written.
    const alone = await Deno.makeTempDir({ prefix: "toyart_baselines_" });
    await assertRejects(
      () => acceptBaselines({ artifactDirs: [shardA], baselinesDir: alone, manifest }),
      Error,
      "not in report.json",
    );
    assertEquals(await listPngs(alone), []);
    await Deno.remove(alone, { recursive: true });
  } finally {
    for (const dir of [shardA, shardB, baselines]) await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("accept refuses sharded artifacts of different keys or with a case twice", async () => {
  const linux = await makeArtifact("webgl2-swiftshader-linux");
  const other = await makeArtifact("webgl2-swiftshader-windows");
  const baselines = await Deno.makeTempDir({ prefix: "toyart_baselines_" });
  try {
    await assertRejects(
      () => acceptBaselines({ artifactDirs: [linux, other], baselinesDir: baselines, manifest }),
      Error,
      "backend key",
    );
    await assertRejects(
      () => acceptBaselines({ artifactDirs: [linux, linux], baselinesDir: baselines, manifest }),
      Error,
      "is in",
    );
    assertEquals(await listPngs(baselines), []);
  } finally {
    for (const dir of [linux, other, baselines]) await Deno.remove(dir, { recursive: true });
  }
});
