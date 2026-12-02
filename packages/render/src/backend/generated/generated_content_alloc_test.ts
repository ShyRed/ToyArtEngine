/**
 * PERF-05 allocation gate for generated content (M11 §11.1, §11.7): a steady `render.sync` of a
 * World with settled Recipe and Kit Grid Entities (unchanged Components, nothing pending) compares
 * its inputs without allocating: no Component re-serialization, no signature strings. Avoid-shape
 * checks (every `AVOID_CHECK_FRAMES` Frames, step Recipes with `avoid: "auto"` only) are periodic
 * reads, kept out of this window by `avoid: "none"`. Runs only under `deno task test:alloc`
 * (`--expose-gc`).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { type RecipeDocument, recipesOf } from "@toyart/procgen";
import { generatedBench } from "./generated_test_kit.ts";

const MEADOW: RecipeDocument = {
  type: "recipe",
  formatVersion: 1,
  name: "meadow.alloc-test",
  doc: "Test: daisies.",
  tags: ["test"],
  generator: null,
  generatorVersion: null,
  extends: null,
  seed: null,
  params: {},
  steps: [{
    id: "flowers",
    side: "cosmetic",
    generator: "decorScatter",
    generatorVersion: 1,
    params: { minDistance: 3, margin: 1 },
    input: { points: null, avoid: [] },
    place: [{ recipe: "flower.daisy", weight: 1, variants: 2, variation: {} }],
  }],
};

Deno.test({
  name: "generated content: a steady sync with Recipe and Kit Grid Entities does not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const bench = generatedBench();
    const world = bench.sim.world;
    recipesOf(world).register(MEADOW, "project");
    world.spawn({
      transform: {},
      recipe: { recipe: MEADOW.name, seed: 1, size: { x: 30, y: 30 }, avoid: "none" },
    });
    world.spawn({
      transform: { position: { x: 20, y: 0, z: 0 } },
      recipe: {
        recipe: "rock.boulder",
        seed: 2,
        overrides: { squash: { kind: "number", value: 0.8 } },
      },
    });
    world.spawn({
      transform: { position: { x: 0, y: 0, z: 20 } },
      kitGrid: {
        kit: "kit.hedge",
        cells: Array.from(
          { length: 12 },
          (_, x) => ({ x, y: 0, z: 0, piece: "auto", rotation: 0 }),
        ),
      },
    });
    await bench.settle();
    const applied = bench.content.stats().appliedJobs;
    const origin = { x: 0, y: 0, z: 0 };
    await assertNoAllocation({
      label: "GeneratedContent.sync (steady)",
      warmUp: 1_000,
      iteration: () => bench.content.sync(origin),
    });
    assertEquals(bench.content.stats().appliedJobs, applied, "nothing regenerated");
    bench.content.dispose();
  },
});
