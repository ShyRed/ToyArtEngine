/**
 * M16 invariant 2 and §2.2, checked by a source scan: nothing eager imports the opt-in entries
 * `@toyart/engine/kit`, `/screens` and `/testing`, the lazy decal renderer or the nav code.
 *
 * - Under `packages/engine/` (the umbrella `mod.ts`, `vite.ts`, `preact.ts` and `src/`), no shipped
 *   file outside `src/kit/`, `src/screens/` and `src/testing/` imports `kit.ts`, `screens.ts`,
 *   `testing.ts` or anything under those folders; only tests and test support (`*_test.ts`,
 *   `*_kit.ts`, `test_support.ts`, ...) may.
 * - No other package imports the engine's opt-in entries (tests and test support excepted, as M04 §2
 *   allows for `@toyart/engine`).
 * - `decal_renderer.ts` and `decal_geometry.ts` are only ever loaded by `import()`.
 * - Outside the opt-in folders, engine sources import no nav function from `@toyart/world`, and no
 *   package source reaches into `packages/world/src/nav/` except `packages/world/mod.ts` and the nav
 *   code itself.
 *
 * Needs --allow-read.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";

const repoRoot = new URL("../../../", import.meta.url);

/** Static `from "..."` and side-effect `import "..."` specifiers (not `import("...")`). */
const STATIC_SPECIFIER = /\bfrom\s*["']([^"']+)["']|^\s*import\s*["']([^"']+)["']/gm;
/** Tests, benches and test support (excluded from the Client package). */
const TEST_SUPPORT_FILE =
  /(_test|_bench|_benches|test_support|_kit|_fixture)\.ts$|\/bench_\w+\.ts$/;
/** The opt-in folders of the engine (M16 §2.2). */
const OPT_IN_DIRS = [
  "packages/engine/src/kit/",
  "packages/engine/src/screens/",
  "packages/engine/src/testing/",
];
const OPT_IN_ENTRIES = [
  "packages/engine/kit.ts",
  "packages/engine/screens.ts",
  "packages/engine/testing.ts",
];
const NAV_FUNCTIONS =
  /\b(findPath|createNavMap|createWalkableGrid|walkableGridFromCritical|NAV_DEFAULTS)\b/;

interface StaticImport {
  /** The importing file, relative to the repository root. */
  readonly name: string;
  readonly specifier: string;
  /** The imported file relative to the repository root, for relative specifiers; else null. */
  readonly target: string | null;
  /** The import statement's text up to the specifier (named imports). */
  readonly statement: string;
}

async function* sourceFiles(dir: URL): AsyncGenerator<URL> {
  for await (const entry of Deno.readDir(dir)) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === "vendor") continue;
    const url = new URL(entry.name + (entry.isDirectory ? "/" : ""), dir);
    if (entry.isDirectory) yield* sourceFiles(url);
    else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) yield url;
  }
}

async function staticImportsUnder(dir: string): Promise<StaticImport[]> {
  const found: StaticImport[] = [];
  for await (const file of sourceFiles(new URL(dir, repoRoot))) {
    const source = await Deno.readTextFile(file);
    const name = file.href.slice(repoRoot.href.length);
    for (const match of source.matchAll(STATIC_SPECIFIER)) {
      const specifier = match[1] ?? match[2];
      const target = specifier.startsWith(".")
        ? new URL(specifier, file).href.slice(repoRoot.href.length)
        : null;
      const start = source.lastIndexOf(";", match.index) + 1;
      found.push({ name, specifier, target, statement: source.slice(start, match.index) });
    }
  }
  return found;
}

function inOptIn(name: string): boolean {
  return OPT_IN_DIRS.some((dir) => name.startsWith(dir)) || OPT_IN_ENTRIES.includes(name);
}

Deno.test("M16 invariant 2: engine code outside src/kit, src/screens and src/testing imports none of them", async () => {
  const imports = await staticImportsUnder("packages/engine/");
  assert(imports.length > 500, "the scan found the engine's imports");
  const problems = imports
    .filter(({ name }) => !inOptIn(name) && !TEST_SUPPORT_FILE.test(name))
    .filter(({ target }) =>
      target !== null &&
      (OPT_IN_ENTRIES.includes(target) || OPT_IN_DIRS.some((dir) => target.startsWith(dir)))
    )
    .map(({ name, specifier }) => `${name}: ${specifier}`);
  assertEquals(problems, []);
});

Deno.test("M16 §2.2: no other package's source imports the engine's opt-in entries", async () => {
  const problems = (await staticImportsUnder("packages/"))
    .filter(({ name }) => !name.startsWith("packages/engine/") && !TEST_SUPPORT_FILE.test(name))
    .filter(({ specifier }) => /^@toyart\/engine\/(kit|screens|testing)$/.test(specifier))
    .map(({ name, specifier }) => `${name}: ${specifier}`);
  assertEquals(problems, []);
});

Deno.test("M16 §16: the decal renderer and geometry load only through import()", async () => {
  const problems = (await staticImportsUnder("packages/"))
    .filter(({ specifier }) => /\/decal_(renderer|geometry)\.ts$/.test(specifier))
    .filter(({ name }) => !name.endsWith("_test.ts"))
    .map(({ name, specifier }) => `${name}: ${specifier}`);
  assertEquals(problems, []);
});

Deno.test("M16 invariant 2: eager engine code imports no nav function and nobody reaches into world/src/nav", async () => {
  const engine = (await staticImportsUnder("packages/engine/"))
    .filter(({ name }) => !inOptIn(name) && !TEST_SUPPORT_FILE.test(name))
    .filter(({ specifier, statement }) =>
      specifier === "@toyart/world" && NAV_FUNCTIONS.test(statement)
    )
    .map(({ name }) => `${name}: a nav function from @toyart/world`);
  const reach = (await staticImportsUnder("packages/"))
    .filter(({ target }) => target !== null && target.startsWith("packages/world/src/nav/"))
    .filter(({ name }) =>
      name !== "packages/world/mod.ts" && !name.startsWith("packages/world/src/nav/") &&
      !TEST_SUPPORT_FILE.test(name)
    )
    .map(({ name, specifier }) => `${name}: ${specifier}`);
  assertEquals([...engine, ...reach], []);
});
