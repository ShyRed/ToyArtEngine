/**
 * Exit criterion 2 (first half, inline): every shipped mesh and points Generator is byte-identical
 * for the same seed and params, returns valid meshes, and the shipped Generator Presets stay
 * within the asset-authoring.md triangle budgets.
 */

import { assert, assertEquals } from "@std/assert";
import { createGeneratorRegistry } from "./generator_registry.ts";
import { MESH_GENERATORS } from "./generators/mesh_generators.ts";
import { KIT_PIECE_KINDS } from "./kit/kit_piece_kinds.ts";
import { type GeneratedMesh, meshTriangleCount, validateGeneratedMesh } from "./mesh/mesh_data.ts";
import { hashGeneratedMesh } from "./mesh/mesh_hash.ts";
import { presetInput, presetParams, type RangeEnd } from "./recipes/preset_test_helpers.ts";
import type { ScatterPoints } from "./recipes/recipe_document.ts";
import { SHIPPED_RECIPES } from "./recipes/shipped_presets.ts";

const registry = createGeneratorRegistry(MESH_GENERATORS);
const SEEDS = [1, 42, 4294967295];

/** Triangle budgets per preset kind (asset-authoring.md "Geometry budgets", high quality). */
const BUDGETS: Record<string, readonly [number, number]> = {
  tree: [900, 5000], // a cone fir is three smooth cones: below the 1 500 guideline on purpose
  bush: [300, 3000], // medium prop
  flower: [100, 1500], // small prop; instanced decor stays well below
  grass: [8, 100], // instanced by the ten thousand: a few blades
  rock: [80, 3000], // boulders are medium props, pebbles and stones small props
  kit: [12, 1200], // Kit block / tile, per piece
  house: [3000, 10000], // building
  bridge: [3000, 10000],
  // M21 §14.2 nature Recipes.
  fern: [200, 1500], // small prop
  mushroom: [300, 4000], // a giant one is a medium prop; small clusters stay below
  cactus: [300, 3000], // medium prop
  gourd: [200, 1500], // small prop
  cliff: [100, 3000], // large but plain blocks
  bones: [100, 2000], // small props, a few of them
  post: [20, 600], // fence post
};

/** Budgets of single Recipes whose kind's row does not fit them. */
const RECIPE_BUDGETS: Record<string, readonly [number, number]> = {
  "flower.cluster": [300, 3000], // three daisies: a medium prop
  "tree.fan-palm": [400, 5000], // fronds are flat blobs: lighter than a canopy
};

function fingerprint(output: unknown): string {
  if (isMesh(output)) return hashGeneratedMesh(output);
  const points = output as ScatterPoints;
  return JSON.stringify({ positions: [...points.positions], ranks: [...points.ranks] });
}

function isMesh(output: unknown): output is GeneratedMesh {
  return typeof output === "object" && output !== null && "parts" in output;
}

Deno.test("every mesh Generator is byte-identical for the same seed and params", () => {
  for (const generator of MESH_GENERATORS) {
    for (const seed of SEEDS) {
      const first = registry.run(generator.name, seed, {});
      const second = registry.run(generator.name, seed, {});
      assertEquals(fingerprint(first), fingerprint(second), `${generator.id} seed ${seed}`);
      if (generator.output === "mesh") validateGeneratedMesh(first as GeneratedMesh);
      else {
        const points = first as ScatterPoints;
        assertEquals(points.positions.length, points.ranks.length * 2, generator.id);
        assert(points.ranks.length > 0, `${generator.id} produced no points`);
      }
    }
  }
});

Deno.test("seeded Generators vary with the seed", () => {
  for (const name of ["plant", "rock", "decorScatter", "building", "mushroom", "cactus"]) {
    const a = fingerprint(registry.run(name, 1, {}));
    const b = fingerprint(registry.run(name, 2, {}));
    assert(a !== b, `${name} ignores its seed`);
  }
});

Deno.test("every shipped Generator Preset is deterministic, valid and within its budget", () => {
  for (const recipe of SHIPPED_RECIPES) {
    const generator = registry.get(recipe.generator!);
    for (const end of ["min", "max"] as RangeEnd[]) {
      const params = presetParams(recipe, end);
      const input = presetInput(generator, params, end);
      const output = registry.run(generator.name, 7, params, input);
      assertEquals(
        fingerprint(registry.run(generator.name, 7, params, input)),
        fingerprint(output),
      );
      if (generator.output !== "mesh") continue;
      const mesh = output as GeneratedMesh;
      validateGeneratedMesh(mesh);
      const [low, high] = RECIPE_BUDGETS[recipe.name] ?? BUDGETS[recipe.name.split(".")[0]];
      if (recipe.generator === "kitPiece") {
        for (const piece of KIT_PIECE_KINDS) {
          for (const sides of [0, 5, 7, 15]) {
            const count = meshTriangleCount(
              registry.run("kitPiece", 7, { ...params, piece, sides }),
            );
            assert(
              count >= low && count <= high,
              `${recipe.name} ${piece}/${sides}: ${count} triangles`,
            );
          }
        }
      }
      const triangles = meshTriangleCount(mesh);
      assert(
        triangles >= low && triangles <= high,
        `${recipe.name} (${end}): ${triangles} triangles`,
      );
      assert(mesh.parts.length <= 4);
    }
  }
});

Deno.test("buildings merge into at most 4 parts and carry a door socket", () => {
  const cottage = registry.run<GeneratedMesh>(
    "building",
    3,
    presetParams(SHIPPED_RECIPES.find((r) => r.name === "house.cottage")!, "min"),
  );
  assert(cottage.parts.length <= 4);
  assertEquals(cottage.sockets.map((socket) => socket.name), ["door"]);
  assert(
    cottage.bounds.max.y > 2.8 && cottage.bounds.max.y < 4.5,
    `cottage height ${cottage.bounds.max.y}`,
  );
});
