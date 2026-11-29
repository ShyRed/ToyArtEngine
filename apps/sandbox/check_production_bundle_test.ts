/**
 * The production bundle gate's rules: Rapier (M02 contract §15.3, invariant P10): a Rapier chunk an
 * entry reaches through a modulepreload link or a static import counts as eagerly loaded; one
 * reached only through a dynamic `import()` does not; a Rapier chunk needs the inlined WASM and the
 * bindings. M04 §17.5, D15: glTF addons stay out of eager chunks, no chunk carries dev content
 * machinery, and the shipped content matches its manifest.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import {
  ADDON_MARKERS,
  addonProblems,
  contentProblems,
  eagerChunks,
  ENTRY_GROWTH_BUDGET_BYTES,
  ENTRY_GROWTH_CAP_BYTES,
  forbiddenStringProblems,
  growthProblem,
  growthReport,
  gzipSize,
  isRapierChunk,
  rapierProblems,
  staticImports,
} from "./check_production_bundle.ts";

const HTML_ENTRY = '<script type="module" crossorigin src="/assets/index-a.js"></script>';
const PRELOAD = '<link rel="modulepreload" crossorigin href="/assets/rapier-r.js">';

Deno.test("static imports are found; dynamic import() is not a static edge", () => {
  const code =
    'import{a as b}from"./shared-s.js";import"./side-e.js";const r=()=>import(`./rapier-r.js`);' +
    'const t=import("./three-t.js");';
  assertEquals(staticImports(code), ["shared-s.js", "side-e.js"]);
});

Deno.test("Rapier behind a dynamic import passes; preloaded or statically imported fails", () => {
  const lazy = eagerChunks(
    HTML_ENTRY,
    (chunk) => chunk === "index-a.js" ? staticImports("const r=()=>import(`./rapier-r.js`);") : [],
  );
  assertEquals(rapierProblems(["rapier-r.js"], lazy), []);

  const preloaded = eagerChunks(HTML_ENTRY + PRELOAD, () => []);
  assertEquals(rapierProblems(["rapier-r.js"], preloaded).length, 1);

  const imports: Record<string, string> = {
    "index-a.js": 'import{x}from"./shared-s.js";',
    "shared-s.js": 'import{w}from"./rapier-r.js";',
  };
  const reached = eagerChunks(HTML_ENTRY, (chunk) => staticImports(imports[chunk] ?? ""));
  assertEquals([...reached].sort(), ["index-a.js", "rapier-r.js", "shared-s.js"]);
  assertEquals(rapierProblems(["rapier-r.js"], reached).length, 1);
});

Deno.test("Rapier chunks need the inlined WASM and the bindings; a KTX2Loader-like chunk is not Rapier", () => {
  assertEquals(isRapierChunk('const w="AGFzbQEAAAA...";x.rawintegrationparameters_new();'), true);
  // KTX2Loader inlines the zstd decoder WASM (the marker) but has no Rapier bindings.
  const ktx2 = 'const zstd="AGFzbQEAAAABfwF";console.warn("THREE.KTX2Loader: ...")';
  assertEquals(isRapierChunk(ktx2), false);
  assertEquals(rapierProblems([], new Set()), ["no chunk contains Rapier's inlined WASM"]);
});

Deno.test("glTF addons in eager chunks are problems; lazily imported ones are not", () => {
  const codeOf = new Map([
    ["index-a.js", 'const g=()=>import("./GLTFLoader-g.js");'],
    ["GLTFLoader-g.js", 'throw Error("THREE.GLTFLoader: x");'],
    ["shared-s.js", 'console.warn("THREE.KTX2Loader: y");meshopt_decodeVertexBuffer();'],
  ]);
  assertEquals(addonProblems(codeOf, new Set(["index-a.js"])), []);
  assertEquals(addonProblems(codeOf, new Set(["index-a.js", "shared-s.js"])), [
    "shared-s.js: KTX2Loader is in an eager chunk",
    "shared-s.js: MeshoptDecoder is in an eager chunk",
  ]);
  assertEquals(Object.keys(ADDON_MARKERS).sort(), [
    "DRACOLoader",
    "GLTFLoader",
    "KTX2Loader",
    "MeshoptDecoder",
    "SkeletonUtils",
  ]);
});

Deno.test("dev content machinery strings are problems in any chunk", () => {
  assertEquals(forbiddenStringProblems("a.js", "const x=1;"), []);
  assertEquals(forbiddenStringProblems("a.js", 'hot.on("toyart:content-changed",f)').length, 1);
  assertEquals(forbiddenStringProblems("a.js", "window.toyart=t").length, 1);
  assertEquals(forbiddenStringProblems("a.js", 'import"@gltf-transform/core"').length, 1);
});

Deno.test("shipped content: a missing manifest, missing or changed files and a source folder fail", async () => {
  const bytes = new TextEncoder().encode("{}");
  const hex = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))
    .map((b) => b.toString(16).padStart(2, "0")).join("");
  const manifest = JSON.stringify({
    assets: {
      "level.a": { file: "levels/a.level.json", hash: `sha256-${hex}` },
      "level.b": { file: "levels/b.level.json", hash: `sha256-${hex}` },
      "level.c": { file: "levels/c.level.json", hash: `sha256-${hex}` },
    },
  });
  const files: Record<string, Uint8Array> = {
    "levels/a.level.json": bytes,
    "levels/c.level.json": new TextEncoder().encode("{ }"),
  };
  const read = (file: string) => Promise.resolve(files[file]);
  assertEquals(await contentProblems(undefined, read, false), [
    "dist/content/assets.manifest.json is missing",
  ]);
  assertEquals(await contentProblems(manifest, read, true), [
    "dist/content/source/ was emitted (sources never ship)",
    "level.b: dist/content/levels/b.level.json is missing",
    "level.c: dist/content/levels/c.level.json does not match its manifest hash",
  ]);
});

Deno.test("gzipSize measures the concatenated chunks", async () => {
  const size = await gzipSize(["a".repeat(10_000), "b".repeat(10_000)]);
  assertEquals(size > 0 && size < 1_000, true);
});

Deno.test("growthReport compares with the M03 builds and flags growth above the budget", () => {
  assertEquals(growthReport("apps/demo", 200_159), "apps/demo: 200.2 kB, +10.0 kB since M03");
  assertEquals(
    growthReport("apps/demo", 190_159 + ENTRY_GROWTH_BUDGET_BYTES + 1),
    "apps/demo: 235.2 kB, +45.0 kB since M03 (over the 45 kB M04 budget)",
  );
  assertEquals(growthReport("apps/other", 1_000), "apps/other: 1.0 kB");
});

Deno.test("growth above the measured cap fails the check; growth up to it does not", () => {
  assertEquals(growthProblem("apps/demo", 190_159 + ENTRY_GROWTH_CAP_BYTES), null);
  const problem = growthProblem("apps/demo", 190_159 + ENTRY_GROWTH_CAP_BYTES + 1);
  assertEquals(
    problem?.startsWith("apps/demo: eager chunks grew 75.0 kB since M03, over the 75 kB cap"),
    true,
    problem ?? "",
  );
  assertEquals(growthProblem("apps/other", 10_000_000), null);
});
