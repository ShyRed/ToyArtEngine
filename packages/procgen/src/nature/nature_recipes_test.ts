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
  "tree.layered-oak": "a2c135104209f390",
  "tree.layered-birch": "ddec71628faac0f7",
  "tree.fan-palm": "50aa371b9fc16dff",
  "bush.clump": "ad603bb6ecc2a870",
  "fern.clump": "818cc754e5ab1a94",
  "flower.cluster": "02c2e4a343e4b3c6",
  "mushroom.giant": "0dfe3aa8a4289ab8",
  "mushroom.small-cluster": "c92f8d59bb78dbee",
  "cactus.column": "c4d59b7eaa9196b2",
  "cactus.barrel": "de4bd5c72cae2fb7",
  "gourd.lobed": "2c81e1ca4a6b508f",
  "rock.stack": "1007011ecb658166",
  "cliff.tier": "df44f4e3d84a7ae3",
  "rock.stepping-stone": "636d9c0f42754814",
  "kit.scalloped-ledge": "d2fe489018233b86",
  "kit.rounded-stone-ledge": "c842547b004db7a1",
  "bones.toy": "b477256590c7a99a",
  "post.round-fence": "1a1882a3ee40f94c",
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
