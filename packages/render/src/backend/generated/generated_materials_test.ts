/**
 * The `generated` attribute-set variants of the toy material (M11 §11.2): at most 2 graphs (so 2
 * programs) per Material Family in use, the M03 graph set unchanged, the vertex stage wired, and
 * one shared material per (family, instanced) from the cache. Recording stand-in (no GPU).
 *
 * @module
 */

import { assert, assertEquals, assertNotStrictEquals, assertStrictEquals } from "@std/assert";
import { MATERIAL_FAMILIES } from "@toyart/style";
import { recordingThree, standIn } from "../three_stand_in.ts";
import type { MeshStandardNodeMaterial, TslNode } from "../three_types.ts";
import { defineToyMaterialFactory } from "../materials/material_class.ts";
import { graphKeyId, graphKeyOf, isGeneratedKind } from "../materials/toy_material.ts";
import { toyThree } from "../materials/toy_three.ts";
import { createToySharedUniforms } from "../materials/toy_uniforms.ts";
import { ToyMaterials } from "../materials/toy_materials.ts";
import { StyleUniforms } from "../style_uniforms.ts";
import type { GeneratedVertexStage } from "./generated_vertex.ts";

Deno.test("generated graphs: exactly 2 per Material Family and class; M03 kinds unaffected", () => {
  for (const materialClass of ["lite", "full"] as const) {
    for (const family of MATERIAL_FAMILIES) {
      const ids = new Set(
        (["generated", "generatedInstanced"] as const).map((kind) =>
          graphKeyId(graphKeyOf(family, kind, materialClass))
        ),
      );
      assertEquals(ids.size, 2, family);
      for (const id of ids) assert(!id.includes("|solid"), "never a solid graph id");
    }
  }
  assertEquals(isGeneratedKind("solid"), false);
  assertEquals(isGeneratedKind("generatedInstanced"), true);
});

Deno.test("generated graphs: the generated stage supplies the position, instanced or not", () => {
  const { three } = recordingThree();
  const calls: boolean[] = [];
  const marker = standIn() as unknown as TslNode;
  const stage: GeneratedVertexStage = ({ instanced }) => {
    calls.push(instanced);
    return { positionNode: marker };
  };
  const create = defineToyMaterialFactory(toyThree(three), createToySharedUniforms(three), {
    particle: null,
    tuft: null,
    generated: stage,
  });
  for (const kind of ["generated", "generatedInstanced"] as const) {
    const material = create(graphKeyOf("felt", kind, "full")).material as
      & MeshStandardNodeMaterial
      & { positionNode: TslNode | null };
    assertStrictEquals(material.positionNode, marker, kind);
    assertEquals(material.vertexColors, false, "the graph reads the color attribute itself");
    assertStrictEquals(material.side, toyThree(three).FrontSide);
  }
  assertEquals(calls, [false, true]);
  const solid = create(graphKeyOf("felt", "solid", "full")).material as
    & MeshStandardNodeMaterial
    & { positionNode: TslNode | null };
  assertEquals(solid.positionNode, null, "solid graphs never call the generated stage");
});

Deno.test("generated materials: one shared material per (family, instanced), keyed apart", () => {
  const { three } = recordingThree();
  const uniforms = new StyleUniforms(three);
  const materials = new ToyMaterials(three, uniforms.shared);
  const source = materials.generatedMaterials();
  const a = source.acquire("felt", true);
  const b = source.acquire("felt", true);
  const plain = source.acquire("felt", false);
  assertStrictEquals(a, b);
  assertNotStrictEquals(a, plain);
  const keys = materials.entries().map((entry) => entry.key).sort();
  assertEquals(keys, [
    "felt|#FFFFFF|environment|-1|1.00|solid|generated",
    "felt|#FFFFFF|environment|-1|1.00|solid|generatedInstanced",
  ]);
  assertEquals(materials.entries().map((entry) => entry.kind).sort(), [
    "generated",
    "generatedInstanced",
  ]);
  source.release(a);
  source.release(b);
  source.release(plain);
  assertEquals(materials.entries().every((entry) => entry.references === 0), true);
});

Deno.test("generated graphs: build with the real three.js TSL (node objects only, no GPU)", async () => {
  const { three } = await import("../particles/renderable_test_kit.ts");
  const { createGeneratedVertexStage } = await import("./generated_vertex.ts");
  const create = defineToyMaterialFactory(toyThree(three), createToySharedUniforms(three), {
    particle: null,
    tuft: null,
    generated: createGeneratedVertexStage(three).stage,
  });
  for (const kind of ["generated", "generatedInstanced"] as const) {
    for (const materialClass of ["lite", "full"] as const) {
      const material = create(graphKeyOf("wood", kind, materialClass)).material as
        & MeshStandardNodeMaterial
        & { positionNode: TslNode | null };
      assert(material.colorNode !== null && material.positionNode !== null, kind);
    }
  }
});
