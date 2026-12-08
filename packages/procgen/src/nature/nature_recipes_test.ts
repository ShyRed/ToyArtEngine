/**
 * Nature Recipes v2 (M21 §14.2, PROC-36): each of the 18 shipped Recipes generates a pinned mesh
 * (hash test), names its Texture Bakes, and foliage, trees and rocks are Impostor species.
 *
 * A pinned hash changes only with a Generator Version bump (or a change of the shared mesh
 * finishing step); print the new hashes with `TOYART_PRINT_HASHES=1 deno test ...` and review the
 * meshes in `procgen:preview` before pinning them.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createGeneratorRegistry } from "../generator_registry.ts";
import { MESH_GENERATORS } from "../generators/mesh_generators.ts";
import { type GeneratedMesh, validateGeneratedMesh } from "../mesh/mesh_data.ts";
import { hashGeneratedMesh } from "../mesh/mesh_hash.ts";
import { presetParams, shippedPreset } from "../recipes/preset_test_helpers.ts";
import { NATURE_RECIPE_NAMES } from "../recipes/shipped_presets.ts";

const registry = createGeneratorRegistry(MESH_GENERATORS);

/** Mesh hash of each Recipe at seed 7 with every range at its minimum. */
const PINNED: Readonly<Record<string, string>> = {
  "tree.layered-oak": "880c952b3272d5dc",
  "tree.layered-birch": "3f89112024aaaa4f",
  "tree.fan-palm": "3671c75af8830ac4",
  "bush.clump": "1b660be73b5b483b",
  "fern.clump": "c1da94c79f90d778",
  "flower.cluster": "68b0ae5569881b1f",
  "mushroom.giant": "9edeba4adf89d1ea",
  "mushroom.small-cluster": "746f714acda21dc6",
  "cactus.column": "fc9a2bf12509e6d9",
  "cactus.barrel": "aa23d05f2da9562a",
  "gourd.lobed": "97276e5d86a616ea",
  "rock.stack": "01b1a99b5c7256eb",
  "cliff.tier": "e2c9f33bf673a45d",
  "rock.stepping-stone": "5ef6ab0b9067d2c1",
  "kit.scalloped-ledge": "22c5cba8660cd843",
  "kit.rounded-stone-ledge": "84245638dd0dc87c",
  "bones.toy": "6b810ca25d828524",
  "post.round-fence": "465069634ca83501",
};

/** Recipes built by a `plant@1` form or `toyPrimitive@1`: their parts keep the family bakes. */
const FAMILY_BAKE_RECIPES = ["bush.clump", "flower.cluster", "post.round-fence"];

/** Kinds that are foliage, trees or rocks: Impostor species (§14.2). */
const IMPOSTOR_KINDS = ["tree", "bush", "fern", "rock", "cliff"];

function generate(name: string): GeneratedMesh {
  const recipe = shippedPreset(name);
  return registry.run<GeneratedMesh>(recipe.generator!, 7, presetParams(recipe, "min"));
}

Deno.test("the 18 Nature Recipes of §14.2 are shipped", () => {
  assertEquals(NATURE_RECIPE_NAMES.length, 18);
  assertEquals(Object.keys(PINNED).sort(), [...NATURE_RECIPE_NAMES].sort());
  for (const name of NATURE_RECIPE_NAMES) shippedPreset(name);
});

Deno.test("each Nature Recipe generates its pinned mesh", () => {
  const print = Deno.env.get("TOYART_PRINT_HASHES") === "1";
  const failures: string[] = [];
  for (const name of NATURE_RECIPE_NAMES) {
    const mesh = generate(name);
    validateGeneratedMesh(mesh);
    const hash = hashGeneratedMesh(mesh);
    assertEquals(hashGeneratedMesh(generate(name)), hash, `${name} is not deterministic`);
    if (print) console.log(`  "${name}": "${hash}",`);
    if (hash !== PINNED[name]) failures.push(`${name}: ${hash}`);
  }
  assertEquals(failures, [], "pinned hashes changed");
});

Deno.test("Nature Recipes name a Texture Bake on every part", () => {
  for (const name of NATURE_RECIPE_NAMES) {
    if (FAMILY_BAKE_RECIPES.includes(name)) continue;
    for (const part of generate(name).parts) {
      assert(part.bake !== null, `${name}: the ${part.family} part names no bake`);
    }
  }
});

Deno.test("foliage, trees and rocks are Impostor species; small decor is not", () => {
  for (const name of NATURE_RECIPE_NAMES) {
    const recipe = shippedPreset(name);
    const kind = name.split(".")[0];
    const expected = IMPOSTOR_KINDS.includes(kind) || name === "cactus.column" ||
      name === "mushroom.giant";
    assertEquals(recipe.impostor === true, expected, name);
  }
});
