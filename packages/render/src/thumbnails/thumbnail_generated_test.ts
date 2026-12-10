/**
 * Recipe and Toy Figure thumbnails (M22 §10), headless: a Recipe output becomes one part per
 * instance (capped), a Toy Figure one rest-pose part; the Generation Pool generates both; the
 * built objects share one geometry per mesh and give every material back on release; a World
 * without the procgen Plugin has no thumbnail generation.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertRejects } from "@std/assert";
import { createSimulation } from "@toyart/core";
import type { GeneratedMesh } from "@toyart/procgen";
import { ColorResolver } from "../backend/color_resolver.ts";
import { GeneratedMeshCache } from "../backend/generated/generated_mesh_cache.ts";
import {
  generatedBench,
  recordingGeneratedMaterials,
} from "../backend/generated/generated_test_kit.ts";
import { three } from "../backend/particles/renderable_test_kit.ts";
import { poolThumbnailGeneration } from "../backend/thumbnail_generation.ts";
import {
  generatedThumbnailParts,
  isGeneratedTarget,
  MAX_THUMBNAIL_INSTANCES,
  recipeThumbnailParts,
} from "./thumbnail_generated.ts";
import { addGeneratedParts } from "./thumbnail_generated_build.ts";

const EMPTY_MESH = { parts: [], sockets: [], bounds: {} } as unknown as GeneratedMesh;

Deno.test("a Recipe output is one part per instance, posed by x, y, z, yaw and scale", () => {
  const output = {
    meshes: [{ key: "rock#1", mesh: EMPTY_MESH }],
    batches: [{
      meshKey: "rock#1",
      transforms: Float32Array.of(1, 0, 2, Math.PI, 2, -1, 0, 0, 0, 1),
      tints: new Float32Array(4),
      ranks: Float32Array.of(0.1, 0.2),
      radius: 1,
    }, {
      meshKey: "missing#2",
      transforms: Float32Array.of(0, 0, 0, 0, 1),
      tints: new Float32Array(2),
      ranks: Float32Array.of(0),
      radius: 1,
    }],
  };
  const parts = recipeThumbnailParts(output);
  assertEquals(parts.length, 2);
  assertEquals(parts[0].position, { x: 1, y: 0, z: 2 });
  assertEquals(parts[0].scale, { x: 2, y: 2, z: 2 });
  assertAlmostEquals(parts[0].rotation.y, 1, 1e-6);
  assertAlmostEquals(parts[0].rotation.w, 0, 1e-6);
  assertEquals(parts[1].rotation, { x: 0, y: 0, z: 0, w: 1 });
  assertEquals(recipeThumbnailParts(output, 1).length, 1);
  assert(MAX_THUMBNAIL_INSTANCES > 0);
});

Deno.test("generated targets are told apart from mesh and Prefab targets", async () => {
  assert(isGeneratedTarget({ recipe: "rock.boulder", seed: 1 }));
  assert(isGeneratedTarget({ toyFigure: { archetype: "critter", seed: 2 } }));
  assert(!isGeneratedTarget({ mesh: "mesh.toy-car" }));
  assert(!isGeneratedTarget({ prefab: "prefab.crate" }));
  const calls: string[] = [];
  const generation = {
    recipe: (name: string, seed: number, size: number) => {
      calls.push(`${name}:${seed}:${size}`);
      return Promise.resolve({ meshes: [], batches: [] });
    },
    toyFigure: (archetype: string, seed: number) => {
      calls.push(`${archetype}:${seed}`);
      return Promise.resolve(EMPTY_MESH);
    },
  };
  assertEquals(await generatedThumbnailParts({ recipe: "rock.boulder", seed: 3 }, generation), []);
  const figure = await generatedThumbnailParts(
    { toyFigure: { archetype: "humanoid", seed: 4 } },
    generation,
  );
  assertEquals(figure.map((part) => part.meshKey), ["toyFigure:humanoid:4"]);
  assertEquals(calls, ["rock.boulder:3:8", "humanoid:4"]);
});

Deno.test("the Generation Pool generates Recipe and Toy Figure thumbnails, built and released", async () => {
  const bench = generatedBench();
  try {
    const generation = poolThumbnailGeneration(bench.sim.world);
    assert(generation !== null);
    const recipe = await generatedThumbnailParts({ recipe: "rock.boulder", seed: 5 }, generation);
    assert(recipe.length > 0);
    const figure = await generatedThumbnailParts(
      { toyFigure: { archetype: "critter", seed: 6 } },
      generation,
    );
    assertEquals(figure.length, 1);
    assert(figure[0].mesh.parts.length > 0);
    await assertRejects(() => generation.recipe("no.such-recipe", 1, 8));

    const style = bench.sim.world.resource("style");
    const palette = { style, framePalette: Float64Array.from(style.paletteVector.values) };
    const meshes = new GeneratedMeshCache(three, new ColorResolver(), () => palette);
    const materials = recordingGeneratedMaterials();
    const group = new three.Group();
    const parts = [...figure, ...figure];
    const release = addGeneratedParts({ three, meshes, materials }, group, parts);
    const perMesh = figure[0].mesh.parts.length;
    assertEquals(group.children.length, 2 * perMesh);
    assertEquals(materials.live, perMesh); // one material per mesh part, shared by instances
    assertEquals(meshes.size, 1);
    release();
    assertEquals(group.children.length, 0);
    assertEquals(materials.live, 0);
    assertEquals(meshes.size, 0);
  } finally {
    bench.content.dispose();
  }
});

Deno.test("a World without the procgen Plugin has no thumbnail generation", () => {
  const sim = createSimulation({ plugins: [] });
  assertEquals(poolThumbnailGeneration(sim.world), null);
});
