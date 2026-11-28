/**
 * Invariant U6 (M03 contract §1): no wall clock in pixels. Every shader time input comes from the
 * `toyart_tickTime` uniform; the backend never uses TSL `time`, `deltaTime` or `frameId`, the
 * `film` grain node, or temporal AO/AA. A source scan of `packages/render/src/backend/`.
 *
 * @module
 */

import { assertEquals } from "@std/assert";

/** Forbidden uses (comments are stripped first, so docs may name them). */
const FORBIDDEN: readonly { readonly name: string; readonly pattern: RegExp }[] = [
  { name: "TSL time", pattern: /\b(?:TSL|tsl)\.(?:time|deltaTime|frameId)\b/ },
  {
    name: "destructured TSL time",
    pattern: /\{[^}]*\b(?:time|deltaTime|frameId)\b[^}]*\}\s*=\s*(?:three\.)?TSL\b/,
  },
  { name: "film grain node", pattern: /\bfilm\s*\(|FilmNode/ },
  { name: "temporal AO", pattern: /useTemporalFiltering\s*=\s*true/ },
  { name: "temporal AA", pattern: /\b(?:traa|TRAANode|TAAUNode|taau)\b/ },
];

async function sourceFiles(dir: URL): Promise<URL[]> {
  const files: URL[] = [];
  for await (const entry of Deno.readDir(dir)) {
    const url = new URL(entry.name + (entry.isDirectory ? "/" : ""), dir);
    if (entry.isDirectory) files.push(...await sourceFiles(url));
    else if (entry.name.endsWith(".ts") && !entry.name.endsWith("_test.ts")) files.push(url);
  }
  return files;
}

/** Source without comments (line and block). */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

Deno.test("U6: render/src/backend uses no wall-clock TSL nodes, film grain or temporal filtering", async () => {
  const offenders: string[] = [];
  for (const file of await sourceFiles(new URL("./", import.meta.url))) {
    const text = code(await Deno.readTextFile(file));
    for (const { name, pattern } of FORBIDDEN) {
      if (pattern.test(text)) offenders.push(`${file.pathname.split("/backend/")[1]}: ${name}`);
    }
  }
  assertEquals(offenders, []);
});

Deno.test("U6: the scan catches each forbidden use", () => {
  const samples = [
    "const t = TSL.time;",
    "const { mix, time } = three.TSL;",
    "c = film(c);",
    "aoNode.useTemporalFiltering = true;",
    "const aa = traa(beauty);",
  ];
  for (const sample of samples) {
    assertEquals(FORBIDDEN.some(({ pattern }) => pattern.test(code(sample))), true, sample);
  }
  assertEquals(
    FORBIDDEN.some(({ pattern }) => pattern.test(code("// TSL.time is not used"))),
    false,
  );
});
