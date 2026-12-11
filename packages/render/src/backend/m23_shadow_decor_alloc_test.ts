/**
 * PERF-05 allocation gates of M23 streams B and C (I4): the far cascade caster filter around a
 * shadow render, the per-Frame Decor Cell cull (with the place step before it), and a steady
 * Recipe sync of an Open World Chunk Entity under the ring decor rule. Runs only under
 * `deno task test:alloc` (`--expose-gc`).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createSimulation, definePlugin, defineResource } from "@toyart/core";
import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import {
  createProcgenPlugin,
  type GenerationPool,
  type RecipeDocument,
  recipesOf,
} from "@toyart/procgen";
import { generatedMesh, installGenerators, roundedBox } from "@toyart/procgen/generators";
import { createStylePlugin } from "@toyart/style";
import { ColorResolver } from "./color_resolver.ts";
import { GeneratedMeshCache } from "./generated/generated_mesh_cache.ts";
import { recordingGeneratedMaterials } from "./generated/generated_test_kit.ts";
import { InstancedBatches } from "./generated/instanced_batches.ts";
import { RecipeContent } from "./generated/recipe_content.ts";
import { three } from "./particles/renderable_test_kit.ts";
import {
  FarCasterFilter,
  type FilteredCaster,
  type FilteredGeometry,
  type RenderObjectFunction,
  type RenderObjectHost,
  type WrappableShadowNode,
} from "./shadows/far_caster_filter.ts";

Deno.test({
  name:
    "far cascade filter: a wrapped shadow render with small and large casters does not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const casters: [FilteredCaster, FilteredGeometry][] = [];
    for (let index = 0; index < 64; index++) {
      const elements = new Float32Array(16);
      elements[0] =
        elements[5] =
        elements[10] =
        elements[15] =
          1;
      casters.push([
        {
          matrixWorld: { elements },
          userData: index % 2 === 0 ? {} : { toyartMaxInstanceScale: 3 },
        },
        { boundingSphere: { radius: 0.1 + (index % 8) * 0.1 } },
      ]);
    }
    let drawn = 0;
    const shadowRule: RenderObjectFunction = () => drawn++;
    let slot: RenderObjectFunction | null = null;
    const host: RenderObjectHost = {
      getRenderObjectFunction: () => slot,
      setRenderObjectFunction: (fn) => {
        slot = fn;
      },
    };
    const node: WrappableShadowNode = {
      renderShadow() {
        for (let index = 0; index < casters.length; index++) {
          const [object, geometry] = casters[index];
          slot!(object, null, null, geometry, null, null, null, null, 0);
        }
      },
    };
    const filter = new FarCasterFilter();
    filter.install(node);
    filter.minRadiusM = 0.45;
    const frame = { renderer: host };
    await assertNoAllocation({
      label: "FarCasterFilter (wrapped renderShadow)",
      warmUp: 1_000,
      iteration: () => {
        slot = shadowRule;
        node.renderShadow(frame);
        slot = null;
      },
    });
    assertEquals(filter.skipped > 0 && drawn > 0, true);
  },
});

Deno.test({
  name: "Decor Cells: place and cull of split decor batches do not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const sim = createSimulation({ plugins: [createStylePlugin({ style: "diorama" })] });
    const style = sim.world.resource("style");
    const framePalette = Float64Array.from(style.paletteVector.values);
    const cache = new GeneratedMeshCache(
      three,
      new ColorResolver(),
      () => ({ style, framePalette }),
    );
    const batches = new InstancedBatches(
      three,
      sim.world,
      new three.Scene(),
      recordingGeneratedMaterials(),
      cache,
      1,
    );
    const mesh = generatedMesh([
      roundedBox({ slot: "cream", family: "felt", size: { x: 1, y: 1, z: 1 } }),
    ], []);
    const count = 400;
    const transforms = new Float32Array(count * 5);
    const ranks = new Float32Array(count);
    for (let index = 0; index < count; index++) {
      transforms[index * 5] = ((index * 37) % count) * 0.5;
      transforms[index * 5 + 4] = 1;
      ranks[index] = (index + 0.5) / count;
    }
    const owner = sim.world.spawn({ transform: {} });
    const entry = cache.acquire("bush", mesh);
    cache.advanceColors(entry, 1e9);
    batches.show(owner, [{
      entry,
      placement: {
        meshKey: "bush",
        mesh,
        transforms,
        tints: null,
        ranks,
        thins: true,
        fades: true,
      },
    }]);
    const origin = { x: 0, y: 0, z: 0 };
    const camera = { x: -20, y: 0, z: 0 };
    let culled = 0;
    await assertNoAllocation({
      label: "InstancedBatches.sync + cullDecor",
      warmUp: 1_000,
      iteration: () => {
        batches.sync(origin);
        culled = batches.cullDecor(camera, 60);
      },
    });
    assertEquals(batches.meshesOf(owner.id).length, 7);
    assertEquals(culled > 0, true);
  },
});

/** A Chunk Recipe with decor (grass tufts). */
const CHUNK_RECIPE: RecipeDocument = {
  type: "recipe",
  formatVersion: 1,
  name: "chunk.alloc-test",
  doc: "Test: a Chunk Recipe with decor.",
  tags: ["test"],
  generator: null,
  generatorVersion: null,
  extends: null,
  seed: null,
  params: {},
  steps: [{
    id: "meadow",
    side: "cosmetic",
    generator: "decorScatter",
    generatorVersion: 1,
    params: { minDistance: 2, margin: 0.5 },
    input: { points: null, avoid: [] },
    place: [{ recipe: "grass.tuft", weight: 1, variants: 1, variation: {} }],
  }],
};

Deno.test({
  name: "ring decor: a steady Recipe sync of a far Chunk Entity does not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const chunk = {
      worldId: "w",
      level: "level.open",
      chunk: { x: 0, z: 0 },
      revision: 1,
      recipe: CHUNK_RECIPE.name,
      outputs: [],
    };
    const store = {
      revision: 0,
      get: () => chunk,
      failure: () => undefined,
      heightAt: () => undefined,
    };
    const sim = createSimulation({
      plugins: [
        createStylePlugin({ style: "diorama" }),
        createProcgenPlugin({ generationWorkers: 0 }),
        definePlugin({
          name: "ringDecorAlloc",
          doc: "test",
          resources: [defineResource("criticalData", { doc: "test", create: () => store })],
        }),
      ],
    });
    installGenerators(sim.world);
    recipesOf(sim.world).register(CHUNK_RECIPE, "project");
    let submitted = 0;
    const pool = {
      run() {
        submitted++;
        return new Promise(() => {});
      },
      cancelGroup() {},
    } as unknown as GenerationPool;
    const camera = { x: -300, y: 0, z: 32 };
    const content = new RecipeContent({
      world: sim.world,
      sink: { setOwner() {}, removeOwner() {} },
      pool: () => pool,
      recipes: recipesOf(sim.world),
      kitInfo: () => null,
      now: () => 0,
      ringDecor: { camera: () => camera, cullDistance: () => 60 },
    });
    sim.world.spawn({
      transform: { position: { x: 32, y: 0, z: 32 } },
      recipe: { recipe: CHUNK_RECIPE.name, size: { x: 64, y: 64 }, avoid: "none" },
      criticalInput: { chunkX: 0, chunkZ: 0, revision: 1 },
    });
    sim.world.flush();
    content.sync();
    await assertNoAllocation({
      label: "RecipeContent.sync (ring decor, steady)",
      warmUp: 1_000,
      iteration: () => {
        camera.x = camera.x === -300 ? -301 : -300; // moving, still far: no regeneration
        content.sync();
      },
    });
    assertEquals(submitted, 1, "submitted once, without decor");
    content.dispose();
  },
});
