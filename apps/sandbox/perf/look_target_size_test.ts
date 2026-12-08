/**
 * Look Target size (M21 contract §17.1, §18.2, §20.1): each Look Target Level JSON plus the Recipes
 * it references stays within `limits.generation.levelGzipBytes` (150 kB gzip) of the Budget File,
 * and references no imported mesh, texture, audio or MIDI asset beyond the shared toy set (the
 * sandbox's `content/source/` sidecars). A Look Target Level that does not exist yet is skipped
 * with a note (stream T adds them). The measuring rules are checked on the M11 sample village and
 * on synthetic input, so the test has teeth before the Levels exist.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { readBudgets } from "../../../tools/perf/budgets.ts";
import { levelAvailable, LOOK_LEVELS, missingLevelNote } from "../e2e/look_levels.ts";
import {
  measureLookTarget,
  readRecipes,
  readSidecarAssets,
  type RecipeFile,
} from "./look_target_size.ts";

const REPO_ROOT = new URL("../../../", import.meta.url);
const recipes = await readRecipes([
  new URL("apps/sandbox/content/recipes/", REPO_ROOT),
  new URL("packages/procgen/presets/", REPO_ROOT),
]);
const sharedAssets = await readSidecarAssets(new URL("apps/sandbox/content/source/", REPO_ROOT));

Deno.test("M21 §17.1: every Look Target Level with its Recipes is at most 150 kB gzip", async (t) => {
  const limit = (await readBudgets()).limits.generation.levelGzipBytes;
  assertEquals(limit, 153_600, "the contract's 150 kB");
  for (const level of LOOK_LEVELS) {
    if (!await levelAvailable(level.name)) {
      console.log(missingLevelNote(level.name, `look target size ${level.name}`));
      await t.step({ name: level.name, ignore: true, fn: () => {} });
      continue;
    }
    await t.step(level.name, async () => {
      const text = await Deno.readTextFile(new URL(level.file, REPO_ROOT));
      const download = await measureLookTarget(text, recipes, sharedAssets);
      console.log(
        `${level.name}: ${download.gzipBytes} B gzip with ${download.recipes.length} Recipes`,
      );
      assert(download.gzipBytes <= limit, `${download.gzipBytes} B > ${limit} B`);
      assertEquals(download.foreignAssets, [], "imported assets beyond the shared toy set");
    });
  }
});

Deno.test("the sample village pulls its Recipes transitively and stays small", async () => {
  const text = await Deno.readTextFile(
    new URL("apps/sandbox/content/levels/procgen-village.level.json", REPO_ROOT),
  );
  const download = await measureLookTarget(text, recipes, sharedAssets);
  assert(download.recipes.includes("village.sample"), "the village Recipe");
  assert(download.recipes.includes("house.cottage"), "a Recipe the village Recipe names");
  assert(download.recipes.includes("kit.hedge"), "a Kit Recipe the Level names");
  assert(download.gzipBytes > 1_000 && download.gzipBytes < 153_600, `${download.gzipBytes} B`);
  assertEquals(download.foreignAssets, []);
});

Deno.test("imported assets outside the shared toy set are reported; free types are not", async () => {
  const level = JSON.stringify({
    entities: [
      { mesh: "mesh.imported-rock", texture: "texture.felt-dots" },
      { prefab: "prefab.windup-toy", level: "level.look-glade", graph: "anim.toy-figure" },
      { audio: "audio.new-wind" },
    ],
  });
  const download = await measureLookTarget(level, new Map(), new Set(["texture.felt-dots"]));
  assertEquals(download.foreignAssets, ["audio.new-wind", "mesh.imported-rock"]);
  assertEquals(download.recipes, []);
});

Deno.test("a Recipe cycle is followed once and counted in the gzip size", async () => {
  const recipe = (name: string, next: string): RecipeFile => ({
    name,
    path: `${name}.recipe.json`,
    text: JSON.stringify({ name, steps: [{ recipe: next }], padding: "x".repeat(4_000) }),
  });
  const cycle = new Map([["a.one", recipe("a.one", "a.two")], ["a.two", recipe("a.two", "a.one")]]);
  const alone = await measureLookTarget(JSON.stringify({ e: [] }), cycle, new Set());
  const pulled = await measureLookTarget(JSON.stringify({ e: ["a.one"] }), cycle, new Set());
  assertEquals(pulled.recipes, ["a.one", "a.two"]);
  assert(pulled.gzipBytes > alone.gzipBytes, "the Recipes add to the size");
});
