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
  "tree.layered-oak": "bad5a2d3450390e4",
  "tree.layered-birch": "c8ce6ec5081e4de6",
  "tree.fan-palm": "e149f9000b9e4521",
  "bush.clump": "6f8255691157ece5",
  "fern.clump": "02feb56729ff2b8c",
  "flower.cluster": "773aa85abf3d5005",
  "mushroom.giant": "abbc4f317c7b70ce",
  "mushroom.small-cluster": "170648fc07ce0966",
  "cactus.column": "5a28dcddcb83d339",
  "cactus.barrel": "3ba0a822ffe0ed79",
  "gourd.lobed": "6b771d84be3f7f46",
  "rock.stack": "90e86a02970364f7",
  "cliff.tier": "ce95090dc7877e76",
  "rock.stepping-stone": "e5ee92e4da8c9ede",
  "kit.scalloped-ledge": "86d4e8365a311183",
  "kit.rounded-stone-ledge": "25b3394fbd9fc592",
  "bones.toy": "b126150ce65f0bf8",
  "post.round-fence": "7d40da88f4c3b184",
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
