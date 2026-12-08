/**
 * M21 contract §3.1: every list of Quality levels imports `QualityLevel` / `QUALITY_LEVELS` from
 * `quality.ts` instead of spelling the levels out, so adding a level (`ultra`) reaches them all. A
 * source scan of `packages/`, `apps/` and `tools/` (tests, e2e specs and benches excluded) fails on
 * a new copy of the literal union `"low" | "medium" | "high"` or the array
 * `["low", "medium", "high"]`.
 *
 * Needs --allow-read.
 *
 * @module
 */

import { assertEquals } from "@std/assert";

const ROOT = new URL("../../../", import.meta.url);
const SCANNED = ["packages/", "apps/", "tools/"];
/** The one file that defines the levels. */
const DEFINING_FILE = "packages/render/src/quality.ts";
const SKIPPED_DIRECTORIES = new Set(["node_modules", "dist", "vendor", "out", ".vite"]);

/**
 * A list that already ends in `ultra` is a deliberate copy where the layering forbids the import
 * (audio, tools/visual); each has a test that keeps it equal to `QUALITY_LEVELS`.
 */
const UNION = /"low"\s*\|\s*"medium"\s*\|\s*"high"(?!\s*\|\s*"ultra")/;
const ARRAY = /"low",\s*"medium",\s*"high"(?!,\s*"ultra")/;

function isScannedSource(name: string): boolean {
  if (!(name.endsWith(".ts") || name.endsWith(".tsx"))) return false;
  return !(name.endsWith("_test.ts") || name.endsWith("_test.tsx") ||
    name.endsWith(".e2e.ts") || name.endsWith("_bench.ts"));
}

async function sourceFiles(dir: URL, path: string): Promise<string[]> {
  const files: string[] = [];
  for await (const entry of Deno.readDir(dir)) {
    if (entry.isDirectory) {
      if (SKIPPED_DIRECTORIES.has(entry.name) || entry.name.startsWith(".")) continue;
      files.push(...await sourceFiles(new URL(`${entry.name}/`, dir), `${path}${entry.name}/`));
    } else if (entry.isFile && isScannedSource(entry.name)) {
      files.push(`${path}${entry.name}`);
    }
  }
  return files;
}

/** Source without comments (line and block), so docs may name the levels. */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

Deno.test("no hard-coded list of Quality levels outside quality.ts", async () => {
  const offenders: string[] = [];
  for (const top of SCANNED) {
    for (const file of await sourceFiles(new URL(top, ROOT), top)) {
      if (file === DEFINING_FILE) continue;
      const text = code(await Deno.readTextFile(new URL(file, ROOT)));
      if (UNION.test(text)) offenders.push(`${file}: the "low" | "medium" | "high" union`);
      if (ARRAY.test(text)) offenders.push(`${file}: the ["low", "medium", "high"] array`);
    }
  }
  assertEquals(offenders, [], "import QualityLevel / QUALITY_LEVELS from @toyart/render instead");
});

Deno.test("the scan catches both spellings, across lines", () => {
  assertEquals(UNION.test('type Q = "low" | "medium" | "high";'), true);
  assertEquals(UNION.test('type Q =\n  | "low"\n  | "medium"\n  | "high";'), true);
  assertEquals(ARRAY.test('const q = ["low", "medium", "high"];'), true);
  assertEquals(ARRAY.test('const q = [\n  "low",\n  "medium",\n  "high",\n];'), true);
  assertEquals(UNION.test('type D = "low" | "high";'), false);
  assertEquals(UNION.test('type A = "low" | "medium" | "high" | "ultra";'), false);
  assertEquals(ARRAY.test('const a = ["low", "medium", "high", "ultra"];'), false);
});
