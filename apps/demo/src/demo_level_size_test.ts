/**
 * The Look Target size rule on the demo (M21 contract §17.1, M22 §16.1, §17): each demo Level JSON
 * plus every Recipe it references (transitively, from the demo's `content/recipes/` and the
 * engine's shipped presets) stays within 150 kB gzip. The download is measured the way the sandbox's
 * Look Target test measures it: the texts one after the other, gzipped.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";

/** 150 kB: `limits.generation.levelGzipBytes` of the Budget File (M21 §18.2). */
export const LEVEL_GZIP_LIMIT_BYTES = 153_600;

const levelsDir = new URL("../content/levels/", import.meta.url);
const RECIPE_DIRS = [
  new URL("../content/recipes/", import.meta.url),
  new URL("../../../packages/procgen/presets/", import.meta.url),
];

/** A Recipe or `extends` name named in a document: `"recipe": "…"` or `"extends": "…"`. */
const RECIPE_REFERENCE = /"(?:recipe|extends)":\s*"([^"]+)"/g;

/** Recipe texts by name, from every Recipe folder. */
async function readRecipes(): Promise<Map<string, string>> {
  const recipes = new Map<string, string>();
  for (const dir of RECIPE_DIRS) {
    for await (const entry of Deno.readDir(dir)) {
      if (!entry.name.endsWith(".recipe.json")) continue;
      const text = await Deno.readTextFile(new URL(entry.name, dir));
      recipes.set(JSON.parse(text).name, text);
    }
  }
  return recipes;
}

/** The names of every Recipe `text` reaches, following Recipes that name other Recipes. */
function referencedRecipes(text: string, recipes: ReadonlyMap<string, string>): string[] {
  const found = new Set<string>();
  const queue = [text];
  while (queue.length > 0) {
    for (const match of queue.pop()!.matchAll(RECIPE_REFERENCE)) {
      const name = match[1];
      const recipe = recipes.get(name);
      if (recipe === undefined || found.has(name)) continue;
      found.add(name);
      queue.push(recipe);
    }
  }
  return [...found].sort();
}

/** Gzip size of `texts` written one after the other. */
async function gzipBytes(texts: readonly string[]): Promise<number> {
  const stream = new Blob([...texts]).stream().pipeThrough(new CompressionStream("gzip"));
  return (await new Response(stream).arrayBuffer()).byteLength;
}

Deno.test("each demo Level with its Recipes is at most 150 kB gzip", async (t) => {
  const recipes = await readRecipes();
  let levels = 0;
  for await (const entry of Deno.readDir(levelsDir)) {
    if (!entry.name.endsWith(".level.json")) continue;
    levels++;
    await t.step(entry.name, async () => {
      const text = await Deno.readTextFile(new URL(entry.name, levelsDir));
      const names = referencedRecipes(text, recipes);
      const bytes = await gzipBytes([text, ...names.map((name) => recipes.get(name)!)]);
      assert(
        bytes <= LEVEL_GZIP_LIMIT_BYTES,
        `${entry.name}: ${bytes} B > ${LEVEL_GZIP_LIMIT_BYTES}`,
      );
    });
  }
  assertEquals(levels, 3, "tabletop, shelf-one and windowsill");
});

Deno.test("Recipes are followed transitively: the windowsill pulls its scatter's pebbles", async () => {
  const recipes = await readRecipes();
  const text = await Deno.readTextFile(new URL("windowsill.level.json", levelsDir));
  const names = referencedRecipes(text, recipes);
  for (const name of ["windowsill.pot", "windowsill.pebbles", "rock.pebble-cluster"]) {
    assert(names.includes(name), `${name} in ${names.join(", ")}`);
  }
});
