/**
 * `perf:check` and `perf:accept` (M18 §15.3): the bundle groups (eager, core without three.js,
 * Rapier and the editor, total), the 10 % regression rule with TAE9718, the PERF-03 core limit
 * regardless of the baseline, TAE9719 for an app without a baseline, and the accept writing the
 * canonical budget file.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { DEFAULT_PERF_LIMITS, type PerfBudgets, readBudgets } from "./budgets.ts";
import { compareBundles, excludedFromCore, measureBundles } from "./bundle_budget.ts";
import { gzipSize } from "../../apps/sandbox/check_production_bundle.ts";
import { acceptBundles, runPerfCheck } from "./perf_check.ts";

const RAPIER = `const w="AGFzbQEAAAA";export function rawintegrationparameters_new(){}`;

Deno.test("excludedFromCore: three.js, its addons and decoders, Rapier and the editor", () => {
  assertEquals(excludedFromCore("three.webgpu-BnVgnj3O.js", "x"), "three");
  assertEquals(excludedFromCore("three.core-Cxj327ij.js", "x"), "three");
  assertEquals(excludedFromCore("GLTFLoader-BjnwbR8C.js", "x"), "three");
  assertEquals(excludedFromCore("BloomNode-B5Pd0O7i.js", "x"), "three");
  assertEquals(excludedFromCore("draco_decoder-fzg4nYZr.js", "x"), "three");
  assertEquals(excludedFromCore("meshopt_decoder.module-DXTYc6wn.js", "x"), "three");
  assertEquals(excludedFromCore("rapier-BcnL-M2-.js", RAPIER), "rapier");
  assertEquals(
    excludedFromCore("chunk-a.js", `el.setAttribute("data-toyart-editor","")`),
    "editor",
  );
  assertEquals(excludedFromCore("editor_shell-abc12345.js", "x"), "editor");
  for (const name of ["engine-Bn73NNTN.js", "index-CjXHPK6h.js", "basis_transcoder-o4Hde_L7.js"]) {
    assertEquals(excludedFromCore(name, "x"), null, name);
  }
});

Deno.test("measureBundles: eager follows static imports; core leaves out three and Rapier", async () => {
  const chunks = new Map([
    ["index-a.js", `import{a}from"./engine-b.js";import("./three.webgpu-c.js")`],
    ["engine-b.js", "export const a=1;".repeat(20)],
    ["three.webgpu-c.js", "export const t=2;".repeat(40)],
    ["rapier-d.js", RAPIER],
    ["audio_lazy-e.js", "export const s=3;".repeat(10)],
  ]);
  const html = `<script type="module" src="/assets/index-a.js"></script>`;
  const sizes = await measureBundles(html, chunks);
  const gz = (name: string) => gzipSize([chunks.get(name)!]);
  assertEquals(
    sizes.eager,
    await gzipSize([chunks.get("engine-b.js")!, chunks.get("index-a.js")!]),
  );
  assertEquals(
    sizes.core,
    await gz("audio_lazy-e.js") + await gz("engine-b.js") + await gz("index-a.js"),
  );
  assertEquals(sizes.total, sizes.core + await gz("rapier-d.js") + await gz("three.webgpu-c.js"));
});

Deno.test("compareBundles: 10 % over a baseline fails, at the limit passes, core over 1.5 MB fails", () => {
  const baseline = { sandbox: { eager: 1000, core: 10_000, total: 20_000 } };
  const within = compareBundles(
    { sandbox: { eager: 1100, core: 10_000, total: 19_000 } },
    baseline,
    0.1,
    DEFAULT_PERF_LIMITS.load.coreGzipBytes,
  );
  assertEquals(within.problems, []);
  assertEquals(within.missing, []);
  assertEquals(within.lines.length, 3);
  const over = compareBundles(
    { sandbox: { eager: 1101, core: 10_000, total: 20_000 } },
    baseline,
    0.1,
    DEFAULT_PERF_LIMITS.load.coreGzipBytes,
  );
  assertEquals(over.problems.length, 1);
  assert(over.problems[0].startsWith("sandbox eager: 1.1 kB is +10.1 %"), over.problems[0]);
  const tooBig = compareBundles(
    { sandbox: { eager: 1000, core: 1_600_000, total: 1_600_000 } },
    { sandbox: { eager: 1000, core: 1_590_000, total: 1_590_000 } },
    0.1,
    1_572_864,
  );
  assertEquals(tooBig.problems.length, 1);
  assert(tooBig.problems[0].includes("over the PERF-03 limit"), tooBig.problems[0]);
});

Deno.test("compareBundles: an app without a baseline is reported, not failed (TAE9719)", () => {
  const result = compareBundles({ demo: { eager: 5, core: 6, total: 7 } }, {}, 0.1, 1_572_864);
  assertEquals(result.problems, []);
  assertEquals(result.missing, ["demo"]);
  assertEquals(result.lines, [
    "demo eager: 0.0 kB (no baseline)",
    "demo core: 0.0 kB (no baseline)",
    "demo total: 0.0 kB (no baseline)",
  ]);
});

Deno.test("acceptBundles replaces the measured apps and keeps the others", () => {
  const budgets: PerfBudgets = {
    type: "perfBudgets",
    formatVersion: 1,
    regression: 0.1,
    limits: DEFAULT_PERF_LIMITS,
    bundles: { demo: { eager: 1, core: 2, total: 3 }, sandbox: { eager: 4, core: 5, total: 6 } },
    benchmarks: { "a#b": 1 },
  };
  const accepted = acceptBundles(budgets, { sandbox: { eager: 7, core: 8, total: 9 } });
  assertEquals(accepted.bundles, {
    demo: { eager: 1, core: 2, total: 3 },
    sandbox: { eager: 7, core: 8, total: 9 },
  });
  assertEquals(accepted.benchmarks, { "a#b": 1 });
});

Deno.test("runPerfCheck: warns without baselines, accepts, then fails on a 10 % regression", async () => {
  const dir = await Deno.makeTempDir();
  try {
    const appsDir = new URL(`file:///${dir.replaceAll("\\", "/").replace(/^\//, "")}/apps/`);
    const dist = new URL("game/dist/", appsDir);
    await Deno.mkdir(new URL("assets/", dist), { recursive: true });
    await Deno.writeTextFile(
      new URL("index.html", dist),
      `<script type="module" src="/assets/index-a.js"></script>`,
    );
    const entry = new URL("assets/index-a.js", dist);
    await Deno.writeTextFile(entry, "export const a=1;");
    const budgetsPath = `${dir}/budgets.json`;
    await Deno.copyFile(new URL("./budgets.json", import.meta.url), budgetsPath);
    const options = { budgetsPath, appsDir, apps: ["game"] };
    assertEquals(await runPerfCheck({ ...options, accept: false }), 0);
    assertEquals(await runPerfCheck({ ...options, accept: true }), 0);
    const accepted = await readBudgets(budgetsPath);
    assert(accepted.bundles.game.eager > 0);
    assertEquals(await runPerfCheck({ ...options, accept: false }), 0);
    // Random bytes do not compress: far more than 10 % growth.
    const noise = Array.from(crypto.getRandomValues(new Uint8Array(600)), (b) => b.toString(36));
    await Deno.writeTextFile(entry, `export const a="${noise.join("")}";`);
    assertEquals(await runPerfCheck({ ...options, accept: false }), 1);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});
