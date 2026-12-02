/**
 * The client/server generation boundary (M12 contract §9.3, invariant 2, exit criterion 6):
 * clients never run a critical step, so `packages/` holds no Critical Generator logic. Fails when
 *
 * - a non-test `.ts`/`.tsx` file under `packages/` calls `defineGenerator` with the name of a
 *   Critical Generator listed in `schemas/critical-generators.json`,
 * - `SHIPPED_GENERATORS` contains such a name, or
 * - any file under `packages/` mentions the server's integer math or built-in algorithms
 *   (`IntNoise`, `Fixed16`, `layoutRooms`, `placeObjects`).
 *
 * The catalog is written by the C# `CriticalCatalogTests` in update mode; a checkout without it
 * skips the catalog checks with a message (the name scan still runs).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type {} from "@toyart/procgen";
import { SHIPPED_GENERATORS } from "@toyart/procgen/generators";

const REPO_ROOT = new URL("../../", import.meta.url);
const PACKAGES = new URL("packages/", REPO_ROOT);
const CATALOG = new URL("schemas/critical-generators.json", REPO_ROOT);

/** Names of the server's integer math and built-in Critical Generator algorithms. */
const SERVER_ONLY_WORDS = /\b(IntNoise|Fixed16|layoutRooms|placeObjects)\b/;

/** A `defineGenerator(` call and the `name: "<x>"` it declares (within the call's first lines). */
const DEFINE_GENERATOR_NAME =
  /defineGenerator\s*(?:<[^>]*>)?\s*\(\s*\{[\s\S]{0,400}?\bname:\s*["']([A-Za-z0-9]+)["']/g;

/** Text files of `packages/` (vendored code and build output excluded). */
async function* packageFiles(dir: URL): AsyncGenerator<{ path: string; text: string }> {
  for await (const entry of Deno.readDir(dir)) {
    if (entry.name === "node_modules" || entry.name === "vendor" || entry.name === "dist") continue;
    const url = new URL(entry.isDirectory ? `${entry.name}/` : entry.name, dir);
    if (entry.isDirectory) yield* packageFiles(url);
    else if (/\.(ts|tsx|md|json)$/.test(entry.name)) {
      yield {
        path: url.pathname.slice(PACKAGES.pathname.length),
        text: await Deno.readTextFile(url),
      };
    }
  }
}

/** The Critical Generator names of the catalog, or null when the file is missing. */
async function criticalNames(): Promise<Set<string> | null> {
  let text: string;
  try {
    text = await Deno.readTextFile(CATALOG);
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return null;
    throw error;
  }
  const catalog = JSON.parse(text) as { generators: readonly { name: string }[] };
  return new Set(catalog.generators.map((generator) => generator.name));
}

Deno.test("packages/ defines and ships no Critical Generator and names no server-only math", async () => {
  const names = await criticalNames();
  if (names === null) {
    console.warn(
      "critical_boundary_test: schemas/critical-generators.json is missing; the catalog checks are skipped (run the C# CriticalCatalogTests with TOYART_UPDATE_GOLDEN=1).",
    );
  }
  const problems: string[] = [];
  for await (const file of packageFiles(PACKAGES)) {
    if (SERVER_ONLY_WORDS.test(file.text)) {
      problems.push(`${file.path} mentions ${file.text.match(SERVER_ONLY_WORDS)![1]}`);
    }
    if (names === null || /_test\.tsx?$/.test(file.path) || !/\.tsx?$/.test(file.path)) continue;
    for (const match of file.text.matchAll(DEFINE_GENERATOR_NAME)) {
      if (names.has(match[1])) {
        problems.push(
          `${file.path} defines a Generator named like the Critical Generator ${match[1]}`,
        );
      }
    }
  }
  if (names !== null) {
    for (const generator of SHIPPED_GENERATORS) {
      if (names.has(generator.name)) {
        problems.push(`SHIPPED_GENERATORS contains the Critical Generator ${generator.name}`);
      }
    }
  }
  assertEquals(problems, []);
});

Deno.test("the defineGenerator scan finds the name of a call", () => {
  const text = 'export const g = defineGenerator({\n  name: "terrain",\n  version: 1,\n});';
  assertEquals([...text.matchAll(DEFINE_GENERATOR_NAME)].map((m) => m[1]), ["terrain"]);
  assertEquals(SERVER_ONLY_WORDS.test("const n = IntNoise.Sample(1);"), true);
  assertEquals(SERVER_ONLY_WORDS.test("const n = intNoiseLike;"), false);
});
