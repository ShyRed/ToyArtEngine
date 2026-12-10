/**
 * The garden's download stays small (the Look Target size rule of the engine, M22 §16.1): the Level
 * JSON plus every Recipe it names, directly or through other Recipes (the Game's own in
 * `content/recipes/` and the engine's shipped ones), is at most 150 kB gzip. Everything you see in
 * the garden is generated from these few documents, so a Level that grows past the limit is
 * probably carrying data a Recipe should generate.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { SHIPPED_RECIPES } from "@toyart/procgen/generators";

/** The limit: 150 kB gzip (the engine's Budget File `limits.generation.levelGzipBytes`). */
const LEVEL_GZIP_LIMIT = 153_600;
const CONTENT = new URL("../content/", import.meta.url);

/** Every Recipe the Game can name, as its text by name. */
async function recipeTexts(): Promise<Map<string, string>> {
  const texts = new Map<string, string>();
  for (const recipe of SHIPPED_RECIPES) texts.set(recipe.name, JSON.stringify(recipe, null, 2));
  for await (const entry of Deno.readDir(new URL("recipes/", CONTENT))) {
    if (!entry.name.endsWith(".recipe.json")) continue;
    const text = await Deno.readTextFile(new URL(`recipes/${entry.name}`, CONTENT));
    texts.set((JSON.parse(text) as { name: string }).name, text);
  }
  return texts;
}

/** Every string value in a parsed JSON value. */
function jsonStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) { for (const item of value) jsonStrings(item, out); }
  else if (value !== null && typeof value === "object") {
    for (const item of Object.values(value)) jsonStrings(item, out);
  }
  return out;
}

/** The Recipes `text` names, followed through the Recipes they name, sorted. */
function referencedRecipes(text: string, recipes: ReadonlyMap<string, string>): string[] {
  const found = new Set<string>();
  const pending = [text];
  while (pending.length > 0) {
    for (const value of jsonStrings(JSON.parse(pending.pop()!))) {
      const recipe = recipes.get(value);
      if (recipe === undefined || found.has(value)) continue;
      found.add(value);
      pending.push(recipe);
    }
  }
  return [...found].sort();
}

/** Gzip bytes of `text`. */
async function gzipBytes(text: string): Promise<number> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return (await new Response(stream).arrayBuffer()).byteLength;
}

Deno.test("the garden Level with its Recipes is at most 150 kB gzip", async () => {
  const recipes = await recipeTexts();
  const level = await Deno.readTextFile(new URL("levels/garden.level.json", CONTENT));
  const names = referencedRecipes(level, recipes);
  const bytes = await gzipBytes([level, ...names.map((name) => recipes.get(name)!)].join("\n"));
  assert(bytes <= LEVEL_GZIP_LIMIT, `${bytes} B gzip > ${LEVEL_GZIP_LIMIT} B`);
  // The measure follows the Recipes: the maze, the village and the desert all count.
  for (const name of ["garden.maze", "kit.hedge", "garden.village-flowers", "flower.daisy"]) {
    assert(names.includes(name), `${name} is counted`);
  }
});

Deno.test("Recipe references are followed once, also through a cycle", () => {
  const recipes = new Map([
    ["a.one", JSON.stringify({ name: "a.one", steps: [{ recipe: "a.two" }] })],
    ["a.two", JSON.stringify({ name: "a.two", steps: [{ recipe: "a.one" }] })],
  ]);
  assertEquals(referencedRecipes(JSON.stringify({ recipe: "a.one" }), recipes), ["a.one", "a.two"]);
  assertEquals(referencedRecipes(JSON.stringify({ recipe: "b.none" }), recipes), []);
});
