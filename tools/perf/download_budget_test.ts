/**
 * The showcase download budget (PERF-13, M22 contract §18): the First Playable Set measured on a
 * fixture `dist/` (gzip level 9 for text, file bytes for compressed formats, the document for
 * `/`, missing paths listed), TAE9732 for a missing static asset, TAE9730 naming the five largest resources, the committed limit, and
 * `perf:check --download` on a saved report.
 *
 * @module
 */

import { assert, assertEquals, assertRejects, assertThrows } from "@std/assert";
import { gzipSync } from "node:zlib";
import { DEFAULT_PERF_LIMITS, type PerfBudgets, readBudgets } from "./budgets.ts";
import {
  checkDownloadBudget,
  distFileOf,
  type DownloadReport,
  formatDownloadReport,
  isCompressedFormat,
  isStaticAssetPath,
  measureFirstPlayableSet,
  readDownloadReport,
  recordDownloadReport,
} from "./download_budget.ts";
import { downloadArgument, runDownloadCheck } from "./perf_check.ts";

/** A fixture build: the document, a script, a style sheet, a font and a texture. */
async function fixtureDist(): Promise<string> {
  const dist = await Deno.makeTempDir({ prefix: "toyart-download-" });
  await Deno.mkdir(`${dist}/assets`);
  await Deno.mkdir(`${dist}/content/textures`, { recursive: true });
  await Deno.writeTextFile(`${dist}/index.html`, "<!doctype html><title>x</title>".repeat(20));
  await Deno.writeTextFile(`${dist}/assets/index-a.js`, "export const a = 1;\n".repeat(400));
  await Deno.writeTextFile(`${dist}/assets/index-b.css`, ".toy { color: red; }\n".repeat(50));
  await Deno.writeFile(`${dist}/assets/nunito-latin.woff2`, new Uint8Array(3000).fill(7));
  await Deno.writeFile(`${dist}/content/textures/wood.ktx2`, new Uint8Array(5000).fill(1));
  return dist;
}

function gzipBytes(text: string): number {
  return gzipSync(new TextEncoder().encode(text), { level: 9 }).byteLength;
}

function budgetsWithLimit(limit: number): PerfBudgets {
  return {
    type: "perfBudgets",
    formatVersion: 1,
    regression: 0.1,
    limits: { ...DEFAULT_PERF_LIMITS, download: { firstPlayableGzipBytes: limit } },
    bundles: {},
    benchmarks: {},
  };
}

Deno.test("distFileOf maps the document, drops the query and refuses paths outside dist", () => {
  assertEquals(distFileOf("/"), "index.html");
  assertEquals(distFileOf("/?level=hello&automation=1"), "index.html");
  assertEquals(distFileOf("/levels/"), "levels/index.html");
  assertEquals(distFileOf("/assets/index-a.js#x"), "assets/index-a.js");
  assertEquals(distFileOf("/content/a%20b.png"), "content/a b.png");
  assertEquals(distFileOf("/../secret.txt"), null);
  assertEquals(distFileOf("/%E0%A4%A"), null);
});

Deno.test("compressed formats count their file bytes", () => {
  for (const path of ["/a.woff2", "/b.PNG", "/c.ktx2", "/d.ogg", "/e.webp"]) {
    assert(isCompressedFormat(path), path);
  }
  for (const path of ["/a.js", "/b.css", "/c.json", "/d.glb", "/", "/e.wasm"]) {
    assert(!isCompressedFormat(path), path);
  }
});

Deno.test("measureFirstPlayableSet: gzip 9 for text, bytes for compressed, largest first", async () => {
  const dist = await fixtureDist();
  try {
    const report = await measureFirstPlayableSet(
      dist,
      [
        "/?level=hello",
        "/assets/index-a.js",
        "/assets/index-b.css",
        "/assets/nunito-latin.woff2",
        "/content/textures/wood.ktx2",
        "/assets/index-a.js", // fetched twice: counted once
        "/api/session", // a server call: no file
      ],
      "fixture",
    );
    assertEquals(report.format, "toyart-download-report");
    assertEquals(report.version, 1);
    assertEquals(report.app, "fixture");
    const sizes = Object.fromEntries(report.resources.map((r) => [r.path, r.gzipBytes]));
    assertEquals(sizes["/"], gzipBytes("<!doctype html><title>x</title>".repeat(20)));
    assertEquals(sizes["/assets/index-a.js"], gzipBytes("export const a = 1;\n".repeat(400)));
    assertEquals(sizes["/assets/index-b.css"], gzipBytes(".toy { color: red; }\n".repeat(50)));
    assertEquals(sizes["/assets/nunito-latin.woff2"], 3000);
    assertEquals(sizes["/content/textures/wood.ktx2"], 5000);
    assertEquals(report.resources.length, 5);
    assertEquals(report.resources[0].path, "/content/textures/wood.ktx2");
    assertEquals(
      report.totalGzipBytes,
      report.resources.reduce((sum, resource) => sum + resource.gzipBytes, 0),
    );
    assertEquals(report.missing, ["/api/session"]);
  } finally {
    await Deno.remove(dist, { recursive: true });
  }
});

Deno.test("checkDownloadBudget: at the limit passes; over it TAE9730 names the five largest", () => {
  const resources = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ path: `/r${n}.js`, gzipBytes: n * 100 }));
  const report: DownloadReport = {
    format: "toyart-download-report",
    version: 1,
    app: "demo",
    resources,
    totalGzipBytes: 2800,
  };
  checkDownloadBudget(report, budgetsWithLimit(2800));
  const error = assertThrows(() => checkDownloadBudget(report, budgetsWithLimit(2799)));
  const message = (error as Error).message;
  assertEquals((error as { code?: string }).code, "TAE9730");
  assert(message.includes("demo"), message);
  assert(message.includes("2800") && message.includes("2799"), message);
  for (const n of [7, 6, 5, 4, 3]) assert(message.includes(`/r${n}.js ${n * 100}`), message);
  assert(!message.includes("/r2.js") && !message.includes("/r1.js"), message);
});

Deno.test("static asset paths: build output and content JSON, not API calls", () => {
  for (
    const path of [
      "/",
      "/?level=hello",
      "/levels/",
      "/index.html",
      "/assets/index-a.js",
      "/assets/index-b.css?v=1",
      "/assets/nunito-latin.woff2",
      "/content/textures/wood.ktx2",
      "/content/imported/toy.glb",
      "/content/levels/hello.level.json",
      "/game/content/manifest.json",
      "/icons/toy-icons.svg",
    ]
  ) assert(isStaticAssetPath(path), path);
  for (const path of ["/api/session", "/api/settings.json", "/healthz", "/ws"]) {
    assert(!isStaticAssetPath(path), path);
  }
});

Deno.test("checkDownloadBudget: a missing static asset fails with TAE9732 before the total", async () => {
  const dist = await fixtureDist();
  try {
    // The page loaded its script and styles from a base path the measured dist/ does not have.
    const report = await measureFirstPlayableSet(
      dist,
      ["/", "/game/assets/index-a.js", "/game/assets/index-b.css", "/api/session"],
      "fixture",
    );
    assertEquals(report.missing, [
      "/api/session",
      "/game/assets/index-a.js",
      "/game/assets/index-b.css",
    ]);
    const error = assertThrows(() => checkDownloadBudget(report, budgetsWithLimit(1e9)));
    const message = (error as Error).message;
    assertEquals((error as { code?: string }).code, "TAE9732");
    assert(message.includes("/game/assets/index-a.js"), message);
    assert(message.includes("/game/assets/index-b.css"), message);
    assert(!message.includes("/api/session"), message);
    // Only an API call missing: the budget check runs as before.
    checkDownloadBudget({ ...report, missing: ["/api/session"] }, budgetsWithLimit(1e9));
  } finally {
    await Deno.remove(dist, { recursive: true });
  }
});

Deno.test("the budget file sets the 3 MB First Playable limit", async () => {
  const budgets = await readBudgets();
  assertEquals(budgets.limits.download.firstPlayableGzipBytes, 3_145_728);
  assertEquals(DEFAULT_PERF_LIMITS.download.firstPlayableGzipBytes, 3_145_728);
});

Deno.test("perf:check --download checks a saved report", async () => {
  assertEquals(downloadArgument(["--accept"]), null);
  assertEquals(downloadArgument(["--download", "a.json"]), "a.json");
  assertThrows(() => downloadArgument(["--download"]));
  const dir = await Deno.makeTempDir({ prefix: "toyart-download-check-" });
  try {
    const budgetsPath = `${dir}/budgets.json`;
    await Deno.writeTextFile(budgetsPath, JSON.stringify(budgetsWithLimit(1000)));
    const report = (total: number): DownloadReport => ({
      format: "toyart-download-report",
      version: 1,
      app: "demo",
      resources: [{ path: "/", gzipBytes: total }],
      totalGzipBytes: total,
    });
    await Deno.writeTextFile(`${dir}/small.json`, formatDownloadReport(report(1000)));
    await Deno.writeTextFile(`${dir}/large.json`, formatDownloadReport(report(1001)));
    const log = console.log;
    const error = console.error;
    console.log = () => {};
    console.error = () => {};
    try {
      assertEquals(await runDownloadCheck(`${dir}/small.json`, budgetsPath), 0);
      assertEquals(await runDownloadCheck(`${dir}/large.json`, budgetsPath), 1);
    } finally {
      console.log = log;
      console.error = error;
    }
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});

Deno.test("recordDownloadReport writes the report, also when it fails the budget", async () => {
  const dist = await fixtureDist();
  try {
    const reportPath = `${dist}/download-report.json`;
    const log = console.log;
    console.log = () => {};
    try {
      const options = {
        dist,
        paths: ["/", "/assets/index-a.js"],
        app: "fixture",
        reportPath,
      };
      const report = await recordDownloadReport({ ...options, budgets: budgetsWithLimit(1e6) });
      assertEquals(await readDownloadReport(reportPath), report);
      const error = await assertRejects(() =>
        recordDownloadReport({ ...options, budgets: budgetsWithLimit(1) })
      );
      assertEquals((error as { code?: string }).code, "TAE9730");
      assertEquals((await readDownloadReport(reportPath)).totalGzipBytes, report.totalGzipBytes);
    } finally {
      console.log = log;
    }
  } finally {
    await Deno.remove(dist, { recursive: true });
  }
});
