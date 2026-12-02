import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { createRecipeLibrary } from "./recipe_library.ts";
import { singleRecipe, stepRecipe } from "./test_recipes.ts";

const oak = singleRecipe("tree.round-oak", "plant", { tags: ["tree"] });
const fir = singleRecipe("tree.cone-fir", "plant", { tags: ["tree"] });
const boulder = singleRecipe("rock.boulder", "rock", { tags: ["rock"] });

Deno.test("register, get, has, list with filters; revision bumps", () => {
  const library = createRecipeLibrary([oak, boulder]);
  assertEquals(library.revision, 0);
  assert(library.has("tree.round-oak"));
  assertEquals(library.get("rock.boulder"), boulder);
  library.register(fir, "project");
  assertEquals(library.revision, 1);
  assertEquals(library.list().map((row) => row.name), [
    "rock.boulder",
    "tree.cone-fir",
    "tree.round-oak",
  ]);
  assertEquals(library.list({ tag: "tree" }).map((row) => row.origin), ["project", "engine"]);
  assertEquals(library.list({ generator: "rock" }).map((row) => row.name), ["rock.boulder"]);
  assertEquals(library.list({ generator: "rock" })[0].steps, 0);
  library.unregister("tree.cone-fir");
  assertEquals(library.revision, 2);
  library.unregister("tree.cone-fir");
  assertEquals(library.revision, 2);
});

Deno.test("get: TAE7905 with did-you-mean", () => {
  const library = createRecipeLibrary([oak]);
  const error = assertThrows(() => library.get("tree.round-oka"));
  assert(isToyArtError(error, "TAE7905"));
  assert(error.message.includes("tree.round-oak"), error.message);
});

Deno.test("register: same origin replaces; a different document from the other origin is TAE7906", () => {
  const library = createRecipeLibrary([oak]);
  const changed = { ...oak, doc: "Changed." };
  library.register(changed, "engine");
  assertEquals(library.get("tree.round-oak").doc, "Changed.");
  library.register(changed, "project"); // identical document from the other origin: kept
  assertEquals(library.originOf("tree.round-oak"), "engine");
  const error = assertThrows(() => library.register(oak, "project"));
  assert(isToyArtError(error, "TAE7906"));
});

Deno.test("register: two Project files (different Asset IDs) under one name are TAE7906", () => {
  const library = createRecipeLibrary();
  library.register({ ...fir, id: "recipe.tree-cone-fir" } as never, "project");
  library.register({ ...fir, id: "recipe.tree-cone-fir", doc: "Edited." } as never, "project");
  assertEquals(library.get("tree.cone-fir").doc, "Edited.");
  const error = assertThrows(() =>
    library.register({ ...fir, id: "recipe.other-fir" } as never, "project")
  );
  assert(isToyArtError(error, "TAE7906"));
});

Deno.test("closure: extends, placements and Recipe-valued params, sorted", () => {
  const tall = singleRecipe("tree.tall-pine", "plant", { extends: "tree.cone-fir" });
  const kit = singleRecipe("kit.cottage", "kitPiece");
  const house = singleRecipe("house.cottage", "building", { params: { kit: "kit.cottage" } });
  const village = stepRecipe("village.sample", [{
    id: "trees",
    side: "cosmetic",
    generator: "decorScatter",
    generatorVersion: 1,
    params: { label: "not a recipe" },
    input: { points: null, avoid: [] },
    place: [
      { recipe: "tree.tall-pine", weight: 1, variants: 4, variation: {} },
      { recipe: "house.cottage", weight: 1, variants: 1, variation: {} },
    ],
  }]);
  const library = createRecipeLibrary([oak, fir, tall, kit, house, village]);
  assertEquals(library.closure("village.sample").map((recipe) => recipe.name), [
    "house.cottage",
    "kit.cottage",
    "tree.cone-fir",
    "tree.tall-pine",
    "village.sample",
  ]);
  assertEquals(library.closure("tree.round-oak").map((recipe) => recipe.name), [
    "tree.round-oak",
  ]);
  library.unregister("tree.cone-fir");
  const error = assertThrows(() => library.closure("village.sample"));
  assert(isToyArtError(error, "TAE7905"));
});
