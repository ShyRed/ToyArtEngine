/**
 * The production bundle gate's rules: Rapier (M02 contract §15.3, invariant P10): a Rapier chunk an
 * entry reaches through a modulepreload link or a static import counts as eagerly loaded; one
 * reached only through a dynamic `import()` does not; a Rapier chunk needs the inlined WASM and the
 * bindings. M04 §17.5, D15: glTF addons stay out of eager chunks, no chunk carries dev content
 * machinery, and the shipped content matches its manifest. M05 §19.5, I13: the dev gate (no dev
 * panel chunk, no panel markers or built-in Console Commands), Preact never eager (never at all in
 * the demo), one signals copy. M06 §16.4: the eager growth over the measured M05 builds (8 kB
 * warning, 64 kB cap since M15). The dev-gate rules also run on the real plain production build when one is in dist.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import {
  ADDON_MARKERS,
  addonProblems,
  checkApp,
  contentProblems,
  DEV_PANEL_MODULES,
  devPanelChunkProblems,
  eagerChunks,
  EDITOR_MARKER,
  EDITOR_MODULES,
  editorEagerProblems,
  editorProblems,
  ENTRY_GROWTH_BUDGET_BYTES,
  ENTRY_GROWTH_CAP_BYTES,
  FORBIDDEN_STRINGS,
  forbiddenStringProblems,
  growthProblem,
  growthReport,
  gzipSize,
  isRapierChunk,
  LAZY_ENTRY_MARKERS,
  lazyEntryProblems,
  M05_EAGER_GZIP_BYTES,
  preactProblems,
  problemsIn,
  rapierProblems,
  staticImports,
  studioFontAssetProblems,
} from "./check_production_bundle.ts";
import { NET_TESTING_MARKER } from "@toyart/net/testing";
import { ENGINE_TESTING_MARKER } from "@toyart/engine/testing";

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

Deno.test("M24 §5, I5: the automation and realtime entries fail in an eager chunk only", () => {
  const codeOf = new Map([
    ["index-a.js", 'const a=()=>import("./load_automation-l.js"),r=()=>import("./realtime-r.js");'],
    ["load_automation-l.js", 'g("haptics.lastPlay",()=>h.lastPlay);'],
    [
      "realtime-r.js",
      'log.warn("the accessToken callback failed; sending Hello without a token");',
    ],
  ]);
  assertEquals(lazyEntryProblems(codeOf, new Set(["index-a.js"])), []);
  assertEquals(
    lazyEntryProblems(codeOf, new Set(["index-a.js", "load_automation-l.js", "realtime-r.js"])),
    [
      "load_automation-l.js: the lazy automation entry is in an eager chunk (M24 §5)",
      "realtime-r.js: the lazy @toyart/net/realtime entry is in an eager chunk (M24 §5)",
    ],
  );
  assertEquals(Object.keys(LAZY_ENTRY_MARKERS).sort(), [
    "@toyart/net/realtime",
    "automation",
    "input recording",
  ]);
  const recording = new Map([[
    "recording_code-c.js",
    'p(o,a,"flags 0..7 (1 held, 2 pressed, 4 released)",f)',
  ]]);
  assertEquals(lazyEntryProblems(recording, new Set(["index-a.js"])), []);
  assertEquals(lazyEntryProblems(recording, new Set(["recording_code-c.js"])), [
    "recording_code-c.js: the lazy input recording entry is in an eager chunk (M24 §5)",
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

Deno.test("growthReport compares with the M05 builds and flags growth above the 8 kB budget", () => {
  const demo = M05_EAGER_GZIP_BYTES["apps/demo"];
  assertEquals(demo, 314_135);
  assertEquals(M05_EAGER_GZIP_BYTES["apps/sandbox"], 323_989);
  assertEquals(ENTRY_GROWTH_BUDGET_BYTES, 8_000);
  assertEquals(growthReport("apps/demo", demo + 5_000), "apps/demo: 319.1 kB, +5.0 kB since M05");
  assertEquals(
    growthReport("apps/demo", demo + ENTRY_GROWTH_BUDGET_BYTES + 1),
    "apps/demo: 322.1 kB, +8.0 kB since M05 (over the 8 kB M06 budget)",
  );
  assertEquals(growthReport("apps/other", 1_000), "apps/other: 1.0 kB");
});

Deno.test("growth above the 80 kB cap fails the check; growth up to it does not", () => {
  const demo = M05_EAGER_GZIP_BYTES["apps/demo"];
  assertEquals(ENTRY_GROWTH_CAP_BYTES, 80_000, "80 kB again in M24 (§2.3)");
  assertEquals(growthProblem("apps/demo", demo + ENTRY_GROWTH_CAP_BYTES), null);
  const problem = growthProblem("apps/demo", demo + ENTRY_GROWTH_CAP_BYTES + 1);
  assertEquals(
    problem?.startsWith("apps/demo: eager chunks grew 80.0 kB since M05, over the 80 kB cap"),
    true,
    problem ?? "",
  );
  assertEquals(growthProblem("apps/other", 10_000_000), null);
});

Deno.test("dev gate: a chunk named after a dev panel module is a problem", () => {
  assertEquals(DEV_PANEL_MODULES, [
    "mount_dev_panels",
    "console_panel",
    "dev_tools_panel",
    "network_panel",
    "tool_dock",
    "profiler_panel",
  ]);
  assertEquals(devPanelChunkProblems(["index-a.js", "rapier-r.js", "three.core-c.js"]), []);
  assertEquals(devPanelChunkProblems(["index-a.js", "mount_dev_panels-x1.js"]), [
    "mount_dev_panels-x1.js: a dev panel chunk was emitted (the literal dev gate was not folded)",
  ]);
  assertEquals(devPanelChunkProblems(["console_panel-a.js", "dev_tools_panel-b.js"]).length, 2);
  assertEquals(devPanelChunkProblems(["tool_dock-a.js", "profiler_panel-b.js"]).length, 2);
});

Deno.test("M22 §2.3: Inter, JetBrains Mono and the Studio font table fail a plain build", () => {
  assertEquals(
    studioFontAssetProblems([
      "index-a.js",
      "nunito-latin-wght-normal-x.woff2",
      "atkinson-hyperlegible-next-latin-y.woff2",
    ]),
    [],
  );
  assertEquals(studioFontAssetProblems(["inter-latin-wght-normal-a1.woff2"]), [
    "inter-latin-wght-normal-a1.woff2: a Studio font file was emitted (Studio fonts are editor-only, §2.3)",
  ]);
  assertEquals(
    studioFontAssetProblems([
      "jetbrains-mono-latin-wght-normal-b2.woff2",
      "studio_font_faces.g-c3.js",
    ]).length,
    2,
  );
});

Deno.test("dev gate: panel markers and the built-in Console Commands are forbidden in every chunk", () => {
  for (
    const marker of ["data-toyart-dev-console", "data-toyart-dev-tools", "data-toyart-dev-panel"]
  ) {
    assert(FORBIDDEN_STRINGS.includes(marker));
    assertEquals(forbiddenStringProblems("lazy-l.js", `e.setAttribute("${marker}","")`).length, 1);
  }
  const builtins = 'doc:"Teleports the Player Character to x y z (physics teleport)."';
  assertEquals(forbiddenStringProblems("index-a.js", builtins).length, 1);
});

Deno.test("M24 §2.3: the net test fakes' marker is forbidden in every chunk", () => {
  assert(FORBIDDEN_STRINGS.includes(NET_TESTING_MARKER));
  const fake = `Object.defineProperty(s,Symbol.toStringTag,{value:"${NET_TESTING_MARKER}"})`;
  assertEquals(forbiddenStringProblems("lazy-l.js", fake).length, 1);
});

Deno.test("M24 §2.3: the Test World's marker is forbidden in every chunk", () => {
  assert(FORBIDDEN_STRINGS.includes(ENGINE_TESTING_MARKER));
  const testWorld = `class q{constructor(){this[Symbol.toStringTag]="${ENGINE_TESTING_MARKER}"}}`;
  assertEquals(forbiddenStringProblems("index-a.js", testWorld).length, 1);
});

Deno.test("Preact: never in an eager chunk, never in the demo; one signals copy", () => {
  const preact = "if(n.dangerouslySetInnerHTML)x()";
  const signals = 'throw new Error("Cycle detected")';
  const lazy = new Map([["index-a.js", "main()"], ["rebinding-r.js", preact + signals]]);
  assertEquals(preactProblems(lazy, new Set(["index-a.js"]), false), []);
  assertEquals(preactProblems(lazy, new Set(["index-a.js", "rebinding-r.js"]), false), [
    "rebinding-r.js: Preact is in an eager chunk",
  ]);
  assertEquals(preactProblems(lazy, new Set(["index-a.js"]), true), [
    "rebinding-r.js: contains Preact, which this app never imports",
  ]);
  const twice = new Map([["a.js", signals], ["b.js", signals]]);
  assertEquals(preactProblems(twice, new Set(), false), [
    "@preact/signals-core is bundled 2 times: a.js, b.js",
  ]);
});

Deno.test("M08 E1: the editor marker and editor chunk names fail a plain build", () => {
  const clean = new Map([["index-a.js", "const editor=null;"], ["lazy-b.js", "export{}"]]);
  assertEquals(editorProblems(clean, ["index-a.js", "lazy-b.js"]), []);
  const marked = new Map([["mod-c.js", `e.setAttribute("${EDITOR_MARKER}","")`]]);
  assertEquals(editorProblems(marked, ["mod-c.js"]), [
    `mod-c.js: contains "${EDITOR_MARKER}" (editor code in a build without the opt-in)`,
  ]);
  for (const module of EDITOR_MODULES) {
    assertEquals(editorProblems(new Map(), [`${module}-x.js`]).length, 1, module);
  }
});

Deno.test("M08 E1: with the opt-in the editor may be bundled, but never in an eager chunk", () => {
  const codeOf = new Map([
    ["index-a.js", "import('./mod-c.js')"],
    ["mod-c.js", `"${EDITOR_MARKER}"`],
  ]);
  assertEquals(editorEagerProblems(codeOf, new Set(["index-a.js"])), []);
  assertEquals(editorEagerProblems(codeOf, new Set(["index-a.js", "mod-c.js"])), [
    "mod-c.js: the editor is in an eager chunk",
  ]);
});

Deno.test("M08 E1: an env object with VITE_TOYART_EDITOR true is an editor build", () => {
  assertEquals(
    problemsIn("x.js", 'const e={DEV:!1,VITE_TOYART_EDITOR:"true"}'),
    ['x.js: VITE_TOYART_EDITOR is "true" (a build with the editor opt-in)'],
  );
  assertEquals(problemsIn("y.js", 'const e={DEV:!1,"VITE_TOYART_EDITOR":"true"}').length, 1);
  assertEquals(problemsIn("z.js", "const e={DEV:!1}"), []);
});

Deno.test("M14: the AudioWorklet asset gets every check, import.meta.env included", () => {
  const code = "var buildEnv = import.meta.env;";
  assertEquals(problemsIn("apps/sandbox: toy-synth-processor-TPZFE0_9.js", code).length, 1);
  assertEquals(problemsIn("apps/sandbox: engine-x.js", code).length, 1);
  assertEquals(
    problemsIn("toy-synth-processor-x.js", 'const e={DEV:!1,VITE_TOYART_EDITOR:"true"}').length,
    1,
  );
});

/** True when `dist` of `app` holds a plain production build (not the e2e automation build). */
async function plainBuildIn(app: string): Promise<boolean> {
  const assets = new URL(`../../${app}/dist/assets/`, import.meta.url);
  try {
    for await (const entry of Deno.readDir(assets)) {
      if (!entry.name.endsWith(".js")) continue;
      const code = await Deno.readTextFile(new URL(entry.name, assets));
      if (/VITE_TOYART_AUTOMATION:s*["'`]true["'`]/.test(code)) return false;
    }
    return true;
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return false;
    throw error;
  }
}

Deno.test("the dev-gate, Preact and lazy entry rules hold on the real plain production build (when built)", async () => {
  for (const app of ["apps/sandbox", "apps/demo"]) {
    if (!(await plainBuildIn(app))) continue; // no dist, or the automation build of deno task e2e
    const { problems } = await checkApp(app);
    const devGate = problems.filter((problem) =>
      /dev panel|data-toyart-dev|Teleports the Player Character|Preact|signals-core|editor|lazy|Studio font/
        .test(problem)
    );
    assertEquals(devGate, [], `${app}: ${devGate.join("; ")}`);
  }
});
