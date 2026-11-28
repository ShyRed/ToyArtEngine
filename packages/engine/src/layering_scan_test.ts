/**
 * Layering rules checked by a source scan (M03 contract §16.4), for files the static graph of
 * `@toyart/engine` does not reach (`layering_test.ts` walks that graph):
 *
 * - no file in `packages/render/` (tests included) imports `@toyart/animation` or
 *   `@toyart/physics`, or a relative path into those packages: render reads their data by
 *   Component name or through injected seams (U10);
 * - `tools/visual/` imports nothing from `packages/` except `@toyart/style`'s OKLab helpers, and in
 *   tests `@toyart/render`'s `encodePng`.
 *
 * Needs --allow-read.
 *
 * @module
 */

import { assertEquals } from "@std/assert";

const repoRoot = new URL("../../../", import.meta.url);

/** `from "..."`, `import "..."` and `import("...")` specifiers of one source file. */
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*)["']([^"']+)["']/g;

/** Every `.ts` file under `dir`. */
async function* sourceFiles(dir: URL): AsyncGenerator<URL> {
  for await (const entry of Deno.readDir(dir)) {
    if (entry.name === "node_modules" || entry.name === "dist") continue;
    const url = new URL(entry.name + (entry.isDirectory ? "/" : ""), dir);
    if (entry.isDirectory) yield* sourceFiles(url);
    else if (entry.name.endsWith(".ts")) yield url;
  }
}

/** Each import of each file under `dir`: the file (relative to the repo) and the specifier. */
async function importsUnder(
  dir: string,
): Promise<{ readonly file: URL; readonly name: string; readonly specifier: string }[]> {
  const found: { file: URL; name: string; specifier: string }[] = [];
  for await (const file of sourceFiles(new URL(dir, repoRoot))) {
    const source = await Deno.readTextFile(file);
    const name = file.href.slice(repoRoot.href.length);
    for (const match of source.matchAll(SPECIFIER)) found.push({ file, name, specifier: match[1] });
  }
  return found;
}

Deno.test("no render file imports @toyart/animation or @toyart/physics (tests included)", async () => {
  const forbidden = ["packages/animation/", "packages/physics/"].map((dir) =>
    new URL(dir, repoRoot).href
  );
  const problems: string[] = [];
  const imports = await importsUnder("packages/render/");
  for (const { file, name, specifier } of imports) {
    const byName = specifier.startsWith("@toyart/animation") ||
      specifier.startsWith("@toyart/physics");
    const byPath = specifier.startsWith(".") &&
      forbidden.some((dir) => new URL(specifier, file).href.startsWith(dir));
    if (byName || byPath) problems.push(`${name}: ${specifier}`);
  }
  assertEquals(problems, []);
  assertEquals(imports.length > 100, true, "the scan found render's imports");
});

Deno.test("tools/visual imports only @toyart/style's OKLab helpers (and encodePng in tests)", async () => {
  const packagesDir = new URL("packages/", repoRoot).href;
  const problems: string[] = [];
  const imports = await importsUnder("tools/visual/");
  for (const { file, name, specifier } of imports) {
    const isTest = name.endsWith("_test.ts");
    if (specifier.startsWith(".")) {
      if (new URL(specifier, file).href.startsWith(packagesDir)) {
        problems.push(`${name}: ${specifier}`);
      }
      continue;
    }
    if (!specifier.startsWith("@toyart/")) continue;
    const allowed = specifier === "@toyart/style" || (isTest && specifier === "@toyart/render");
    if (!allowed) problems.push(`${name}: ${specifier}`);
  }
  assertEquals(problems, []);
  // The named imports from @toyart/style are OKLab helpers only.
  for (const { file, name, specifier } of imports) {
    if (specifier !== "@toyart/style") continue;
    const source = await Deno.readTextFile(file);
    const names = [
      ...source.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["']@toyart\/style["']/g),
    ].flatMap((match) => match[1].split(",").map((part) => part.trim()).filter((part) => part));
    for (const imported of names) {
      const isColor = /oklab|srgb|linear/i.test(imported);
      if (!isColor) problems.push(`${name}: ${imported} from @toyart/style`);
    }
  }
  assertEquals(problems, []);
});
