import { assert, assertEquals } from "@std/assert";
import { formatDocument } from "@toyart/assets";
import type { FieldDef } from "@toyart/core";
import { createGeneratorRegistry } from "../generator_registry.ts";
import { MESH_GENERATORS } from "../generators/mesh_generators.ts";
import { SHIPPED_GENERATORS } from "../shipped_generators.ts";
import { isRange } from "./preset_test_helpers.ts";
import { createRecipeLibrary } from "./recipe_library.ts";
import { resolveRecipe } from "./resolve_params.ts";
import { runRecipe } from "./run_recipe.ts";
import { SHIPPED_RECIPES } from "./shipped_presets.ts";

const PRESET_DIR = new URL("../../presets/", import.meta.url);
const STYLE_DIR = new URL("../../../style/presets/", import.meta.url);
/** Reserved gameplay slots decor never uses (art-style invariant 8). */
const RESERVED_SLOTS = ["hero-primary", "collectible", "hazard", "hazard-stripe"];

/** The §8 table of the M11 contract and the Nature Recipes v2 of M21 §14.2. */
const EXPECTED_NAMES = [
  "bones.toy",
  "bridge.plank",
  "bush.clump",
  "bush.round",
  "cactus.barrel",
  "cactus.column",
  "cliff.tier",
  "fern.clump",
  "flower.cluster",
  "flower.daisy",
  "gourd.lobed",
  "grass.tuft",
  "house.cottage",
  "house.tower",
  "kit.cottage",
  "kit.grass-floor",
  "kit.hedge",
  "kit.picket-fence",
  "kit.ramp",
  "kit.rounded-stone-ledge",
  "kit.scalloped-ledge",
  "kit.stairs",
  "kit.stone-path",
  "kit.stone-wall",
  "kit.wood-floor",
  "mushroom.giant",
  "mushroom.small-cluster",
  "post.round-fence",
  "rock.boulder",
  "rock.flat-stone",
  "rock.pebble-cluster",
  "rock.stack",
  "rock.stepping-stone",
  "scatter.meadow",
  "tree.cone-fir",
  "tree.fan-palm",
  "tree.layered-birch",
  "tree.layered-oak",
  "tree.lollipop",
  "tree.round-oak",
];

async function styleSlots(): Promise<Set<string>[]> {
  const sets: Set<string>[] = [];
  for await (const entry of Deno.readDir(STYLE_DIR)) {
    if (!entry.name.endsWith(".style.json")) continue;
    const style = JSON.parse(await Deno.readTextFile(new URL(entry.name, STYLE_DIR)));
    sets.push(new Set(Object.keys(style.palette.slots)));
  }
  return sets;
}

Deno.test("SHIPPED_RECIPES holds every preset file, sorted by name", async () => {
  const files: string[] = [];
  for await (const entry of Deno.readDir(PRESET_DIR)) files.push(entry.name);
  assertEquals(files.sort(), EXPECTED_NAMES.map((name) => `${name}.recipe.json`));
  assertEquals(SHIPPED_RECIPES.map((recipe) => recipe.name), EXPECTED_NAMES);
});

Deno.test("every preset file is canonical JSON and named after its file", async () => {
  for (const recipe of SHIPPED_RECIPES) {
    const text = await Deno.readTextFile(new URL(`${recipe.name}.recipe.json`, PRESET_DIR));
    assertEquals(formatDocument(JSON.parse(text)), text, `${recipe.name} is not canonical`);
    assertEquals(JSON.parse(text).name, recipe.name);
    assertEquals(recipe.type, "recipe");
    assertEquals(recipe.formatVersion, 1);
    assertEquals(recipe.seed, null, `${recipe.name}: a Generator Preset has no seed`);
    assertEquals(recipe.steps, []);
    assert(/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/.test(recipe.name), recipe.name);
  }
});

Deno.test("every param exists in its Generator and every range is well-formed", () => {
  for (const recipe of SHIPPED_RECIPES) {
    const generator = MESH_GENERATORS.find((candidate) => candidate.name === recipe.generator);
    assert(generator !== undefined, `${recipe.name}: unknown Generator ${recipe.generator}`);
    assertEquals(recipe.generatorVersion, generator.version, recipe.name);
    for (const [key, value] of Object.entries(recipe.params)) {
      const field = (generator.params as Record<string, FieldDef>)[key];
      assert(field !== undefined, `${recipe.name}: ${generator.name} has no param ${key}`);
      if (!isRange(value)) continue;
      assert(
        field.kind === "number" || field.kind === "integer",
        `${recipe.name}.${key}: not numeric`,
      );
      const [min, max] = value;
      assert(min <= max, `${recipe.name}.${key}: min > max`);
      assert(
        field.min === undefined || min >= field.min,
        `${recipe.name}.${key}: below ${field.min}`,
      );
      assert(
        field.max === undefined || max <= field.max,
        `${recipe.name}.${key}: above ${field.max}`,
      );
      if (field.kind === "integer") {
        assert(
          Number.isInteger(min) && Number.isInteger(max),
          `${recipe.name}.${key}: not integers`,
        );
      }
    }
  }
});

Deno.test("presets use Palette Slots of both Style Presets, never reserved gameplay slots", async () => {
  const styles = await styleSlots();
  assert(styles.length >= 2);
  for (const recipe of SHIPPED_RECIPES) {
    for (const [key, value] of Object.entries(recipe.params)) {
      if (!(key === "slot" || key.endsWith("Slot"))) continue;
      assert(typeof value === "string", `${recipe.name}.${key}`);
      assert(!RESERVED_SLOTS.includes(value), `${recipe.name}.${key}: reserved slot ${value}`);
      for (const slots of styles) {
        assert(slots.has(value), `${recipe.name}.${key}: unknown slot ${value}`);
      }
    }
  }
});

Deno.test("every shipped preset resolves for any seed and generates only allowed Palette Slots", async () => {
  const styles = await styleSlots();
  const generators = createGeneratorRegistry(SHIPPED_GENERATORS);
  const library = createRecipeLibrary(SHIPPED_RECIPES);
  for (const recipe of SHIPPED_RECIPES) {
    for (const seed of [0, 7, 4294967295]) {
      // Resolution fills the Generator defaults, so a default slot no preset names is checked too.
      const resolved = resolveRecipe(library, generators, recipe.name, { seed });
      const resolvedSlots = [resolved, ...Object.values(resolved.recipes)].flatMap((entry) =>
        Object.entries(entry.params)
          .filter(([key]) => key === "slot" || key.endsWith("Slot"))
          .map(([key, value]) => [`${entry.name}.${key}`, value] as const)
      );
      const output = runRecipe({ library, generators }, recipe.name, { seed });
      const meshSlots = output.meshes.flatMap(({ key, mesh }) =>
        mesh.parts.flatMap((part) => part.slots.map((slot) => [key, slot] as const))
      );
      for (const [where, slot] of [...resolvedSlots, ...meshSlots]) {
        assert(typeof slot === "string", `${where}: ${String(slot)}`);
        // Invariant 8: decor never uses the reserved gameplay slots.
        assert(!RESERVED_SLOTS.includes(slot), `${where}: reserved slot ${slot}`);
        for (const slots of styles) assert(slots.has(slot), `${where}: unknown slot ${slot}`);
      }
    }
  }
});
