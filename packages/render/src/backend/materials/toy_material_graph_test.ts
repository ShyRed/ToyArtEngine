/**
 * Toy graphs (STY-08, M03 contract §6.1): one graph per (recipe, material class, kind), properties
 * fixed at creation, emissive in the emissive node, particle kinds on the particle vertex stage.
 * Uses the recording stand-in (no GPU).
 *
 * @module
 */

import { assert, assertEquals, assertStrictEquals } from "@std/assert";
import { MATERIAL_FAMILIES } from "@toyart/style";
import type { MaterialKeyParts, ToyMaterialKind } from "../../materials/material_key.ts";
import type { ParticleVertexStage } from "../seams.ts";
import { recordingThree, standIn } from "../three_stand_in.ts";
import type { MeshStandardNodeMaterial, TslNode } from "../three_types.ts";
import { defineToyMaterialFactory } from "./material_class.ts";
import { graphKeyId, graphKeyOf, type TuftVertexStage } from "./toy_material.ts";
import { toyThree } from "./toy_three.ts";
import { createToySharedUniforms } from "./toy_uniforms.ts";

const KINDS: readonly ToyMaterialKind[] = [
  "solid",
  "cutoutFront",
  "cutoutEdge",
  "particleSolid",
  "particlePaper",
  "particleEmissive",
];

Deno.test("14 graphs per material class: 9 recipes × solid, fiber × 2 cutout kinds, 3 particle kinds", () => {
  for (const materialClass of ["lite", "full"] as const) {
    const ids = new Set<string>();
    for (const family of MATERIAL_FAMILIES) {
      for (const kind of KINDS) ids.add(graphKeyId(graphKeyOf(family, kind, materialClass)));
    }
    assertEquals(ids.size, 14, [...ids].join(" "));
    assert(ids.has(`fiber|${materialClass}|cutoutFront`));
    assert(ids.has(`none|${materialClass}|particleEmissive`));
  }
  assertEquals(graphKeyOf("felt", "tuft", "full").recipe, "fuzz", "tufts use the fuzz graph");
});

function factory(
  particleStage: ParticleVertexStage | null = null,
  tuftStage: TuftVertexStage | null = null,
) {
  const { three } = recordingThree();
  const toy = toyThree(three);
  const shared = createToySharedUniforms(three);
  return {
    toy,
    create: defineToyMaterialFactory(toy, shared, { particle: particleStage, tuft: tuftStage }),
  };
}

const PARTS: MaterialKeyParts = {
  family: "clay",
  colorRef: "coral",
  roleClass: "environment",
  parallaxLayer: -1,
  rimScale: 1,
  kind: "solid",
};

Deno.test("cache-keyed properties are fixed at creation; cutouts and paper particles are two-sided", () => {
  const { toy, create } = factory();
  for (const kind of KINDS) {
    const material = create(graphKeyOf(PARTS.family, kind, "full"))
      .material as MeshStandardNodeMaterial;
    assertEquals(material.roughness, 0.5, kind);
    assertEquals(material.metalness, 0.5, kind);
    assertEquals(material.transparent, false, kind);
    assertEquals(material.alphaTest, 0, kind);
    assertEquals(material.vertexColors, false, kind);
    assertEquals(material.fog, true, kind);
    const twoSided = kind === "cutoutFront" || kind === "cutoutEdge" || kind === "particlePaper";
    assertStrictEquals(material.side, twoSided ? toy.DoubleSide : toy.FrontSide, kind);
  }
});

Deno.test("every graph sets color, emissive, roughness and metalness nodes", () => {
  const { create } = factory();
  for (const kind of KINDS) {
    const handle = create(graphKeyOf("collectible", kind, "full"));
    const material = handle.material as MeshStandardNodeMaterial;
    assert(material.colorNode !== null, kind);
    assert(material.emissiveNode !== null, `${kind}: emissive goes to the emissive node`);
    if (kind.startsWith("particle")) {
      assertStrictEquals(material.roughnessNode, handle.uniforms.roughness, kind);
    } else {
      // M21 §10, §11: the bake (and, on generated kinds, the wear band) add to the roughness.
      assert(material.roughnessNode !== handle.uniforms.roughness, kind);
    }
    assertStrictEquals(material.metalnessNode, handle.uniforms.metalness, kind);
  }
});

Deno.test("the lite class has no normal node; full perturbs it by the bake", () => {
  const { create } = factory();
  const full = create(graphKeyOf("clay", "solid", "full")).material as MeshStandardNodeMaterial;
  const lite = create(graphKeyOf("clay", "solid", "lite")).material as MeshStandardNodeMaterial;
  assert(full.normalNode !== null, "bumps perturb the normal on full");
  assertEquals(lite.normalNode, null);
  const speckle = create(graphKeyOf("vinyl", "solid", "full")).material as MeshStandardNodeMaterial;
  assert(speckle.normalNode !== null, "the bake's normal, even without a detail normal");
});

Deno.test("setMaterialClass swaps the graph and marks the material for one rebuild", () => {
  const { create } = factory();
  const handle = create(graphKeyOf("clay", "solid", "full"));
  const material = handle.material as MeshStandardNodeMaterial;
  material.needsUpdate = false;
  handle.setMaterialClass("lite");
  assertEquals(handle.graph.materialClass, "lite");
  assertEquals(material.normalNode, null);
  assertEquals(material.needsUpdate, true);
});

Deno.test("particle kinds take their position from the particle vertex stage", () => {
  const marker = standIn() as unknown as TslNode;
  const stage: ParticleVertexStage = () => ({ positionNode: marker, alive: marker });
  const { create } = factory(stage);
  for (const kind of ["particleSolid", "particlePaper", "particleEmissive"] as const) {
    const material = create(graphKeyOf("emissive", kind, "full")).material as
      & MeshStandardNodeMaterial
      & { positionNode: TslNode | null };
    assertStrictEquals(material.positionNode, marker, kind);
  }
  const solid = create(graphKeyOf("emissive", "solid", "full")).material as
    & MeshStandardNodeMaterial
    & { positionNode: TslNode | null };
  assertEquals(solid.positionNode, null);
});

Deno.test("particle kinds shade with the stage's spun normal (lit and dark faces swap)", () => {
  const marker = standIn() as unknown as TslNode;
  const normal = standIn() as unknown as TslNode;
  const stage = () => ({ positionNode: marker, alive: marker, normalNode: normal });
  const { create } = factory(stage);
  for (const kind of ["particleSolid", "particlePaper", "particleEmissive"] as const) {
    const material = create(graphKeyOf("emissive", kind, "full")).material as
      & MeshStandardNodeMaterial
      & { normalNode: TslNode | null };
    assertStrictEquals(material.normalNode, normal, kind);
  }
});

Deno.test("the tuft graph takes its position from the tuft vertex stage (stream D)", () => {
  const marker = standIn() as unknown as TslNode;
  const { create } = factory(null, () => ({ positionNode: marker }));
  const tuft = create(graphKeyOf("felt", "tuft", "full")).material as
    & MeshStandardNodeMaterial
    & { positionNode: TslNode | null };
  assertStrictEquals(tuft.positionNode, marker);
});
