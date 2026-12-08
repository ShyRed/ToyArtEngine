/**
 * `toyFigure@1` (M21 contract §15.1, exit criterion "Toy Figures: deterministic mesh hash;
 * triangle budget per Quality"): pinned mesh hashes per archetype, 32 seeds × 4 details within the
 * budget, valid meshes and skins, the Toy Rig, TAE7964 and the worker hand-off.
 *
 * The pins change whenever a figure's output changes (shapes, tessellation, `computeMeshDetail`):
 * bump `toyFigure`'s version in the same change and re-pin.
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { createGeneratorRegistry } from "../generator_registry.ts";
import { validateGeneratedMesh } from "../mesh/mesh_data.ts";
import { hashGeneratedMesh } from "../mesh/mesh_hash.ts";
import { collectTransferables } from "../worker/transferables.ts";
import { runGenerationJob } from "../worker/inline_runner.ts";
import { SHIPPED_GENERATORS } from "../shipped_generators.ts";
import { FIGURE_TRIANGLE_BUDGETS, toyFigure } from "./toy_figure_generator.ts";
import { randomToyFigureSpec, toyFigureParams } from "./toy_figure_rules.ts";
import { FIGURE_PARTS, type GeneratedFigure, type ToyFigureSpec } from "./toy_figure_spec.ts";
import { TOY_RIG_BONES, TOY_RIG_PARENTS } from "./toy_rig.ts";

const registry = createGeneratorRegistry([toyFigure as never]);

function generate(spec: ToyFigureSpec, seed: number): GeneratedFigure {
  return registry.run<GeneratedFigure>("toyFigure", seed, toyFigureParams(spec));
}

/** Every part and the largest proportions: the most triangles a seed can reach. */
function heaviest(spec: ToyFigureSpec, index: number): ToyFigureSpec {
  return {
    ...spec,
    headScale: 1,
    bodyRoundness: 1,
    limbThickness: 1,
    legLength: 1,
    parts: {
      hat: FIGURE_PARTS.hat[index % 4],
      hair: FIGURE_PARTS.hair[index % 4],
      tool: FIGURE_PARTS.tool[index % 4],
      backpack: FIGURE_PARTS.backpack[index % 4],
    },
  };
}

/** Pinned mesh hash per archetype (seed 7, its random spec, detail 2). */
const PINNED: Record<"humanoid" | "critter", string> = {
  humanoid: "e5ec587f581345b0",
  critter: "3a8df2c36f197478",
};

Deno.test("toyFigure@1 is deterministic and pinned per archetype", () => {
  for (const archetype of ["humanoid", "critter"] as const) {
    const spec = randomToyFigureSpec(7, archetype);
    const first = hashGeneratedMesh(generate(spec, 7).mesh);
    assertEquals(hashGeneratedMesh(generate(spec, 7).mesh), first, archetype);
    assertEquals(first, PINNED[archetype], `${archetype} meshHash`);
  }
});

Deno.test("32 seeds x 4 details stay within the triangle budget of their detail", () => {
  for (const archetype of ["humanoid", "critter"] as const) {
    for (let detail = 0; detail < 4; detail++) {
      for (let seed = 0; seed < 32; seed++) {
        const random = { ...randomToyFigureSpec(seed, archetype), detail };
        for (const spec of [random, heaviest(random, seed)]) {
          const figure = generate(spec, seed);
          const label = `${archetype} detail ${detail} seed ${seed}`;
          assert(figure.triangles <= FIGURE_TRIANGLE_BUDGETS[detail], label);
          assert(figure.triangles > FIGURE_TRIANGLE_BUDGETS[detail] * 0.25, `${label} too coarse`);
        }
      }
    }
  }
});

Deno.test("a figure is a valid skinned mesh on the 14-bone Toy Rig", () => {
  for (const archetype of ["humanoid", "critter"] as const) {
    const spec = heaviest(randomToyFigureSpec(3, archetype), 1);
    const figure = generate(spec, 3);
    validateGeneratedMesh(figure.mesh);
    assertEquals(figure.bones.map((bone) => bone.name), [...TOY_RIG_BONES]);
    assertEquals(figure.bones.map((bone) => bone.parent), [...TOY_RIG_PARENTS]);
    let triangles = 0;
    figure.mesh.parts.forEach((part, index) => {
      const vertices = part.positions.length / 3;
      triangles += part.indices.length / 3;
      assertEquals(figure.skinIndices[index].length, vertices * 4);
      const weights = figure.skinWeights[index];
      for (let v = 0; v < vertices; v++) {
        const sum = weights[v * 4] + weights[v * 4 + 1] + weights[v * 4 + 2] + weights[v * 4 + 3];
        assert(Math.abs(sum - 1) < 1e-5, `weights of vertex ${v} sum to ${sum}`);
      }
      for (const bone of figure.skinIndices[index]) assert(bone < TOY_RIG_BONES.length);
    });
    assertEquals(figure.triangles, triangles);
    const hips = figure.bones[1].position[1];
    assertEquals(figure.hipsHeight, hips);
    assert(figure.hipsHeight > 0 && figure.hipsHeight < spec.height / 2, archetype);
    const top = figure.mesh.bounds.max.y;
    assert(Math.abs(top - spec.height) < spec.height * 0.25, `${archetype} height ${top}`);
    assertEquals(figure.faceQuad.bone, "head");
    assert(figure.faceQuad.center[2] > 0, "the face looks along +Z");
  }
});

Deno.test("an arm vertex near the shoulder blends chest and upper arm", () => {
  const figure = generate({ ...randomToyFigureSpec(1, "humanoid"), detail: 3 }, 1);
  const indices = figure.skinIndices[0];
  const weights = figure.skinWeights[0];
  let blended = 0;
  for (let v = 0; v < indices.length / 4; v++) {
    const bones = [indices[v * 4], indices[v * 4 + 1]];
    if (bones.includes(3) && bones.includes(6) && weights[v * 4 + 1] > 0.05) blended++;
  }
  assert(blended > 0, "no vertex blends chest (3) and upperArm-l (6)");
});

Deno.test("an invalid spec fails with TAE7964 listing every problem", () => {
  const spec = {
    ...toyFigureParams(randomToyFigureSpec(1, "humanoid")),
    parts: { hat: "top-hat" },
    colors: { body: "Not A Slot", accent: "coral", skin: "cream", face: "ink" },
  };
  const error = assertThrows(() => registry.run("toyFigure", 1, spec));
  assert(isToyArtError(error, "TAE7964"), String(error));
  assert(error.message.includes("parts.hat"));
  assert(error.message.includes("colors.body"));
});

Deno.test("the Generation Pool runs toyFigure and transfers its buffers", () => {
  const shipped = createGeneratorRegistry(SHIPPED_GENERATORS);
  const spec = randomToyFigureSpec(5, "critter");
  const result = runGenerationJob({
    kind: "generator",
    generator: "toyFigure",
    seed: 5,
    params: toyFigureParams(spec),
  }, shipped);
  assertEquals(result.kind, "generator");
  const figure = (result as { output: GeneratedFigure }).output;
  const buffers = collectTransferables(result);
  const expected = figure.mesh.parts.length * 8 + figure.skinIndices.length * 2;
  assertEquals(buffers.length, expected);
  assertEquals(shipped.get("toyFigure").output, "figure");
});
