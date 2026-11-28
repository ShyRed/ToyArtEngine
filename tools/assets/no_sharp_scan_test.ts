/**
 * No native image stack (M04 §11.5, §17.7, ADR 0046): no file under `tools/` or `packages/`
 * imports `@gltf-transform/functions`, `ndarray-pixels`, `ndarray` or `sharp`, and the root
 * `deno.json` maps none of them (the five geometry transforms are vendored instead).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { REPOSITORY_ROOT } from "./projects.ts";

/** Package names that pull in (or are) the native `sharp` image stack. */
const FORBIDDEN = ["@gltf-transform/functions", "ndarray-pixels", "ndarray", "sharp"];

/** This file: its test strings spell forbidden imports on purpose. */
const SELF = "no_sharp_scan_test.ts";

/** Matches the specifier of static and dynamic imports and re-exports. */
const SPECIFIER = /(?:from\s*|import\s*\(\s*|import\s+)["']([^"']+)["']/g;

/** The package a specifier names ("npm:sharp@0.35.5/lib" -> "sharp", "@a/b/c" -> "@a/b"). */
export function packageOf(specifier: string): string {
  const bare = specifier.replace(/^npm:\/?/, "");
  const parts = bare.split("/");
  const name = bare.startsWith("@") ? `${parts[0]}/${parts[1] ?? ""}` : parts[0];
  return name.replace(/(.)@[^/]*$/, "$1");
}

/** The text without block and line comments (upstream doc comments show example imports). */
function withoutComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

/** Forbidden imports in one source text (comments ignored), as "file: specifier" lines. */
export function forbiddenImports(file: string, text: string): string[] {
  const found: string[] = [];
  for (const match of withoutComments(text).matchAll(SPECIFIER)) {
    if (FORBIDDEN.includes(packageOf(match[1]))) found.push(`${file}: ${match[1]}`);
  }
  return found;
}

async function scan(folder: URL, prefix: string, out: string[]): Promise<void> {
  for await (const entry of Deno.readDir(folder)) {
    if (entry.name === "node_modules" || entry.name === "dist") continue;
    const url = new URL(entry.isDirectory ? `${entry.name}/` : entry.name, folder);
    if (entry.isDirectory) await scan(url, `${prefix}${entry.name}/`, out);
    else if (/\.(ts|tsx|js|mjs)$/.test(entry.name) && entry.name !== SELF) {
      out.push(...forbiddenImports(`${prefix}${entry.name}`, await Deno.readTextFile(url)));
    }
  }
}

Deno.test("packageOf and forbiddenImports recognise every spelling", () => {
  assertEquals(packageOf("npm:sharp@0.35.5"), "sharp");
  assertEquals(packageOf("npm:@gltf-transform/functions@4.5.1"), "@gltf-transform/functions");
  assertEquals(packageOf("@gltf-transform/core"), "@gltf-transform/core");
  assertEquals(packageOf("ndarray-pixels"), "ndarray-pixels");
  assertEquals(
    forbiddenImports(
      "x.ts",
      'import { dedup } from "@gltf-transform/functions";\nconst s = await import("sharp");',
    ),
    ["x.ts: @gltf-transform/functions", "x.ts: sharp"],
  );
  assertEquals(forbiddenImports("y.ts", 'import type { NdArray } from "ndarray";'), [
    "y.ts: ndarray",
  ]);
  assertEquals(forbiddenImports("z.ts", 'import { Document } from "@gltf-transform/core";'), []);
});

Deno.test("no file under tools/ or packages/ imports @gltf-transform/functions, ndarray or sharp", async () => {
  const found: string[] = [];
  await scan(new URL("tools/", REPOSITORY_ROOT), "tools/", found);
  await scan(new URL("packages/", REPOSITORY_ROOT), "packages/", found);
  assertEquals(found, []);
});

Deno.test("the root deno.json maps none of the forbidden packages", async () => {
  const config = JSON.parse(await Deno.readTextFile(new URL("deno.json", REPOSITORY_ROOT)));
  const mapped = Object.entries(config.imports as Record<string, string>)
    .filter(([key, value]) =>
      FORBIDDEN.includes(packageOf(key)) || FORBIDDEN.includes(packageOf(value))
    );
  assertEquals(mapped, []);
});
