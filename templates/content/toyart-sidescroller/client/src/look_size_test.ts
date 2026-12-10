/**
 * The download size of each meadow (M22 contract §16.1): a Level JSON plus the Project Recipes it
 * names (`content/recipes/`, followed through Recipes that name other Project Recipes) stays at
 * most 150 kB gzip, the Look Target size rule. The engine's shipped Recipes (`mushroom.giant`,
 * `kit.rounded-stone-ledge`, ...) are part of the engine's code and are not counted again.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { MEADOW_LEVELS } from "./meadows.ts";

/** The Look Target size rule: 150 kB gzip. */
const LEVEL_GZIP_LIMIT = 153_600;

const CONTENT = new URL("../content/", import.meta.url);

/** The gzip size (bytes) of `text`. */
async function gzipBytes(text: string): Promise<number> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return (await new Response(stream).arrayBuffer()).byteLength;
}

/** Every Project Recipe by its `name`, with its file text. */
async function projectRecipes(): Promise<Map<string, string>> {
  const recipes = new Map<string, string>();
  for await (const entry of Deno.readDir(new URL("recipes/", CONTENT))) {
    if (!entry.name.endsWith(".recipe.json")) continue;
    const text = await Deno.readTextFile(new URL(`recipes/${entry.name}`, CONTENT));
    recipes.set(JSON.parse(text).name, text);
  }
  return recipes;
}

/** The Project Recipes `text` names, directly or through another Project Recipe. */
function namedRecipes(text: string, recipes: Map<string, string>): string[] {
  const found = new Set<string>();
  const visit = (source: string) => {
    for (const [name, recipeText] of recipes) {
      if (found.has(name) || !source.includes(`"${name}"`)) continue;
      found.add(name);
      visit(recipeText);
    }
  };
  visit(text);
  return [...found].sort();
}

/** The gzip size of a Level and the Project Recipes it names, measured as one download. */
async function levelDownload(
  levelText: string,
  recipes: Map<string, string>,
): Promise<{ readonly gzipBytes: number; readonly recipes: string[] }> {
  const names = namedRecipes(levelText, recipes);
  const texts = [levelText, ...names.map((name) => recipes.get(name)!)];
  return { gzipBytes: await gzipBytes(texts.join("\n")), recipes: names };
}

Deno.test("every meadow with its Recipes is at most 150 kB gzip", async (t) => {
  const recipes = await projectRecipes();
  for (const level of MEADOW_LEVELS) {
    await t.step(level, async () => {
      const file = `levels/${level.replace(/^level\./, "")}.level.json`;
      const download = await levelDownload(
        await Deno.readTextFile(new URL(file, CONTENT)),
        recipes,
      );
      assertEquals(download.recipes, ["meadow.ledge-face", "meadow.props"]);
      assert(
        download.gzipBytes <= LEVEL_GZIP_LIMIT,
        `${download.gzipBytes} B > ${LEVEL_GZIP_LIMIT} B`,
      );
    });
  }
});

Deno.test("a Recipe named through another Recipe is counted once", async () => {
  const recipes = new Map([
    ["a.one", JSON.stringify({ name: "a.one", steps: [{ recipe: "a.two" }] })],
    [
      "a.two",
      JSON.stringify({ name: "a.two", steps: [{ recipe: "a.one" }], pad: "x".repeat(900) }),
    ],
  ]);
  const alone = await levelDownload(JSON.stringify({ entities: [] }), recipes);
  const pulled = await levelDownload(JSON.stringify({ entities: [{ recipe: "a.one" }] }), recipes);
  assertEquals(alone.recipes, []);
  assertEquals(pulled.recipes, ["a.one", "a.two"]);
  assert(pulled.gzipBytes > alone.gzipBytes, "the Recipes add to the size");
});
