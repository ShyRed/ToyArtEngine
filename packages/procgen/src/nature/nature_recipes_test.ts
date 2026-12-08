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
  "tree.layered-oak": "2d300d480b04a1ae",
  "tree.layered-birch": "3c880212c828276e",
  "tree.fan-palm": "d0452790a6359824",
  "bush.clump": "4c1f5fea4e465fb1",
  "fern.clump": "9e7ebc1b0a58e79c",
  "flower.cluster": "27c6d2fe8ba0a335",
  "mushroom.giant": "77f2f012d9a7c643",
  "mushroom.small-cluster": "93c99354ca27d201",
  "cactus.column": "ca8c318318c4e138",
  "cactus.barrel": "b4c3a83935120e0c",
  "gourd.lobed": "8d0ae2701c03712f",
  "rock.stack": "5f9c7b0a5d103dcb",
  "cliff.tier": "e920658e869dc9aa",
  "rock.stepping-stone": "1af925543739a32c",
  "kit.scalloped-ledge": "849d8a080c953bc7",
  "kit.rounded-stone-ledge": "459d1e9e34ae0475",
  "bones.toy": "1e1b20db2041ba23",
  "post.round-fence": "22b05af4a49fb877",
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
