/**
 * `runRecipe` with critical input (M12 §12.2): a supplied critical step is skipped, placed
 * instances sit on the terrain, scatter keeps clear of proxies and layout walls, and
 * `decorScatter`'s `onLayout` keeps points off or only on walkable cells.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  type CriticalOutputData,
  LAYOUT_CELL,
  layoutCellAt,
  type LayoutGrid,
  type TerrainField,
  terrainHeightAt,
} from "@toyart/core";
import { createGeneratorRegistry } from "../generator_registry.ts";
import { createRecipeLibrary } from "../recipes/recipe_library.ts";
import type { ScatterPoints } from "../recipes/recipe_document.ts";
import { runRecipe } from "../recipes/run_recipe.ts";
import { singleRecipe, stepRecipe, testBlock } from "../recipes/test_recipes.ts";
import { decorScatter } from "../scatter/decor_scatter_generator.ts";
import {
  CRITICAL_AVOID_MARGIN,
  criticalAvoidShapes,
  isWalkableCell,
  proxyFootprintRadius,
} from "./critical_recipe_input.ts";

const generators = createGeneratorRegistry([testBlock, decorScatter as never]);

/** 17 samples rising along x from 0 to 4 m. */
function slope(): TerrainField {
  const samples = 17;
  const heights = new Float32Array(samples * samples);
  for (let i = 0; i < heights.length; i++) heights[i] = (i % samples) * 0.25;
  return { samples, heights, materials: new Uint8Array(heights.length), materialNames: ["grass"] };
}

/** An 8 × 8 grid of 4 m cells over the whole Chunk: walls on the border, floor inside. */
function room(): LayoutGrid {
  const cells = new Uint8Array(64);
  for (let row = 0; row < 8; row++) {
    for (let column = 0; column < 8; column++) {
      const border = row === 0 || column === 0 || row === 7 || column === 7;
      cells[row * 8 + column] = border ? LAYOUT_CELL.wall : LAYOUT_CELL.floor;
    }
  }
  cells[3 * 8 + 3] = LAYOUT_CELL.empty;
  return {
    cellSize: 4,
    columns: 8,
    rows: 8,
    origin: { x: 16, z: 16 },
    floorY: 0,
    wallHeight: 2,
    cells,
    rooms: [],
    floorKit: "",
    wallKit: "",
  };
}

const PROXY = { kind: "sphere", radius: 3 } as const;

function critical(): Record<string, CriticalOutputData> {
  return {
    ground: { kind: "terrain", data: slope() },
    rooms: { kind: "layout", data: room() },
    things: {
      kind: "placements",
      data: {
        objects: [{
          id: 0,
          type: "rock",
          recipe: "",
          position: { x: 10, y: 0, z: 10 },
          yaw: 0,
          variantSeed: 0,
          proxy: PROXY,
          loot: "",
        }],
      },
    },
  };
}

const library = createRecipeLibrary([
  singleRecipe("block.tall", "testBlock"),
  stepRecipe("yard.test", [
    {
      id: "ground",
      side: "critical",
      generator: "terrain",
      generatorVersion: 1,
      params: {},
      input: { points: null, avoid: [] },
      place: [],
    },
    {
      id: "grass",
      side: "cosmetic",
      generator: "decorScatter",
      generatorVersion: 1,
      params: { minDistance: 0.8, margin: 0 },
      input: { points: null, avoid: [] },
      place: [{ recipe: "block.tall", weight: 1, variants: 1, variation: {} }],
    },
  ]),
]);

Deno.test("instances sit on the terrain and keep clear of proxies and walls", () => {
  const input = critical();
  const output = runRecipe({ library, generators }, "yard.test", {
    seed: 5,
    input: { critical: input },
  });
  assertEquals(output.data.ground, input.ground, "the supplied critical step is the output");
  const transforms = output.batches[0].transforms;
  assert(transforms.length / 5 > 1000);
  const terrain = slope();
  const layout = room();
  for (let i = 0; i < transforms.length; i += 5) {
    const [x, y, z] = [transforms[i], transforms[i + 1], transforms[i + 2]];
    assertAlmostEquals(y, terrainHeightAt(terrain, x + 32, z + 32), 1e-5);
    assert(Math.hypot(x + 22, z + 22) >= 3 + CRITICAL_AVOID_MARGIN, `in the rock proxy: ${x},${z}`);
    assert(layoutCellAt(layout, x + 32, z + 32) !== LAYOUT_CELL.wall, `on a wall: ${x},${z}`);
  }
});

Deno.test("criticalAvoidShapes: one circle per proxy, one rect per wall run", () => {
  const shapes = criticalAvoidShapes(critical());
  assertEquals(shapes.filter((shape) => shape.kind === "circle").length, 1);
  // Rows 0 and 7 are one run each; rows 1..6 have a wall at both ends.
  assertEquals(shapes.filter((shape) => shape.kind === "rect").length, 2 + 6 * 2);
  assertEquals(proxyFootprintRadius({ kind: "box", size: { x: 3, y: 1, z: 4 } }), 2.5);
  assertEquals(criticalAvoidShapes(undefined), []);
});

Deno.test("decorScatter onLayout: avoid, only and any", () => {
  const layout = room();
  const input = {
    size: { x: 64, y: 64 },
    avoid: [],
    critical: { rooms: { kind: "layout", data: layout } },
  };
  const walkable = (points: ScatterPoints) => {
    const flags: boolean[] = [];
    for (let i = 0; i < points.ranks.length; i++) {
      flags.push(isWalkableCell(
        layoutCellAt(layout, points.positions[i * 2] + 32, points.positions[i * 2 + 1] + 32),
      ));
    }
    return flags;
  };
  const run = (onLayout: string) =>
    walkable(generators.run<ScatterPoints>("decorScatter", 3, { minDistance: 2, onLayout }, input));
  const only = run("only");
  const avoid = run("avoid");
  const any = run("any");
  assert(only.length > 0 && only.every(Boolean));
  assert(avoid.length > 0 && avoid.every((flag) => !flag));
  assertEquals(any.length, only.length + avoid.length);
});
