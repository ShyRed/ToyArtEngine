/**
 * The demo's import rule (M02 contract §11.3, M04 §2, M05 §2): the demo is built the way a Game
 * Developer builds a game, so every import is `@toyart/engine` or one of its public subpaths
 * (`@toyart/engine/vite` in `vite.config.ts`, `@toyart/engine/preact` for Preact components), a
 * relative path inside `apps/demo/`, `@std/assert` (tests) or build/test tooling (Vite, its Deno
 * plugin, Playwright, axe-core in the e2e test). Never a package's `src/`, never another
 * `@toyart/*` package, never `apps/sandbox`. `.ts` and `.tsx` files are scanned.
 *
 * @module
 */

import { assertEquals } from "@std/assert";

const demoRoot = new URL("../", import.meta.url);

/** Specifiers the demo may import besides relative paths. */
const ALLOWED = new Set([
  "@toyart/engine",
  "@toyart/engine/vite",
  "@toyart/engine/preact",
  "@std/assert",
  "vite",
  "npm:vite",
  "@deno/vite-plugin",
  "playwright",
  "npm:playwright",
  "axe-core/axe.min.js",
]);

/** `from "..."`, `import "..."` and `import("...")` specifiers of one source file. */
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*)["']([^"']+)["']/g;

async function* sourceFiles(dir: URL): AsyncGenerator<URL> {
  for await (const entry of Deno.readDir(dir)) {
    if (entry.name === "node_modules" || entry.name === "dist") continue;
    const url = new URL(entry.name + (entry.isDirectory ? "/" : ""), dir);
    if (entry.isDirectory) yield* sourceFiles(url);
    else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) yield url;
  }
}

Deno.test("every import in apps/demo is @toyart/engine, relative inside the demo, or tooling", async () => {
  const problems: string[] = [];
  let files = 0;
  for await (const file of sourceFiles(demoRoot)) {
    files++;
    const source = await Deno.readTextFile(file);
    const relativeName = file.href.slice(demoRoot.href.length);
    for (const match of source.matchAll(SPECIFIER)) {
      const specifier = match[1];
      if (specifier.startsWith(".")) {
        const target = new URL(specifier, file).href;
        if (!target.startsWith(demoRoot.href)) problems.push(`${relativeName}: ${specifier}`);
      } else if (!ALLOWED.has(specifier)) {
        problems.push(`${relativeName}: ${specifier}`);
      }
    }
  }
  assertEquals(problems, []);
  assertEquals(files > 10, true, "the scan found the demo's sources");
});
