/**
 * The production bundle gate's Rapier rule (M02 contract §15.3, invariant P10): a Rapier chunk an
 * entry reaches through a modulepreload link or a static import counts as eagerly loaded; one
 * reached only through a dynamic `import()` does not.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { eagerChunks, rapierProblems, staticImports } from "./check_production_bundle.ts";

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
