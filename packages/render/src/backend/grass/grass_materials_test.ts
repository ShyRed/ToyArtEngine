/**
 * The grass materials (REN-38, M21 §8.2, §12.2): blades and cards opt out of the `ultra`
 * screen-space contact shadows, whose march would otherwise shadow blade by blade across the whole
 * field and shift its colour against `high`.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { NO_CONTACT_SHADOWS } from "../materials/toy_lighting_model.ts";
import { type Any, createGrassSharedUniforms } from "./grass_material.ts";
import { createGrassDrawMesh, GrassMaterials } from "./grass_materials.ts";
import { renderPassTagOf } from "../passes/render_pass_tags.ts";

Deno.test("grass materials: blades and cards receive no contact shadows", async () => {
  const three: Any = await import("three/webgpu");
  const scene = new three.Scene();
  const materials = new GrassMaterials(three, createGrassSharedUniforms(three), scene);
  try {
    assertEquals(materials.blades.userData[NO_CONTACT_SHADOWS], true);
    assertEquals(materials.cards.userData[NO_CONTACT_SHADOWS], true);
  } finally {
    materials.dispose();
  }
});

Deno.test("grass draw meshes are tagged grass for the pass report (M24 §4.2)", async () => {
  const three: Any = await import("three/webgpu");
  const mesh = createGrassDrawMesh(
    three,
    new three.BufferGeometry(),
    new three.MeshBasicMaterial(),
    {
      count: 0,
    } as Any,
  );
  assertEquals(renderPassTagOf(mesh), "grass");
});
