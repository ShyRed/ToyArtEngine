/**
 * The debug wireframe switch (DEV-20, M05 contract §15.2): `setWireframe` sets `wireframe` (and
 * bumps the material version) on every toy material, outline hull and Paper Cutout hull, materials
 * created later inherit it, turning it off restores them, and the Renderer facade keeps the setting
 * until a backend exists (headless and before start: no backend, no error).
 *
 * @module
 */

import { assert, assertEquals, assertFalse } from "@std/assert";
import { hullRolesFor } from "../outline/outline_params.ts";
import { styleFixture } from "../materials/style_state_fixture.ts";
import type { MaterialKeyParts } from "../materials/material_key.ts";
import { RendererFacade } from "../renderer_facade.ts";
import { ToyMaterials } from "./materials/toy_materials.ts";
import { Hulls, type HullTarget } from "./outline/hull_meshes.ts";
import { CutoutHulls } from "./cutouts/cutout_hulls.ts";
import { StyleUniforms } from "./style_uniforms.ts";
import { recordingThree } from "./three_stand_in.ts";
import type { BufferGeometry, Mesh } from "./three_types.ts";
import type { MultiMaterialMesh } from "./particles/three_extras.ts";
import { setMaterialWireframe } from "./wireframe.ts";

const FELT: MaterialKeyParts = {
  family: "felt",
  colorRef: "felt-grass",
  roleClass: "gameplay",
  parallaxLayer: -1,
  rimScale: 1,
  kind: "solid",
};

/** A material record whose `wireframe` starts false, like a fresh three.js material. */
function wireframeOf(material: unknown): boolean {
  return (material as { wireframe: unknown }).wireframe === true;
}

/** A fake drawn object that keeps its children. */
function fakeObject(): Mesh {
  return {
    geometry: { name: "geometry" } as unknown as BufferGeometry,
    add() {
      return this;
    },
  } as unknown as Mesh;
}

function setup() {
  const { three } = recordingThree();
  const uniforms = new StyleUniforms(three);
  const materials = new ToyMaterials(three, uniforms.shared);
  const fixture = styleFixture("diorama");
  uniforms.upload(fixture.style, 1);
  materials.applyStyle(uniforms, fixture.style);
  const hulls = new Hulls(three, hullRolesFor("all"));
  const cutoutHulls = new CutoutHulls(three, () => ({ r: 0.5, g: 0.5, b: 0.5 }));
  const target = (id: number, role: HullTarget["role"]): HullTarget => ({
    id,
    object: fakeObject(),
    role,
    outline: "auto",
    materialEntry: materials.acquireEntry({ ...FELT, colorRef: "coral" }),
  });
  const cutoutMesh = (): MultiMaterialMesh =>
    ({
      name: "card",
      geometry: { name: "card" },
      material: [{}],
      add() {},
    }) as unknown as MultiMaterialMesh;
  return { three, materials, hulls, cutoutHulls, target, cutoutMesh };
}

Deno.test("setMaterialWireframe writes wireframe and needsUpdate only on a change", () => {
  const material = { wireframe: false, needsUpdate: false };
  setMaterialWireframe(material, false);
  assertFalse(material.needsUpdate);
  setMaterialWireframe(material, true);
  assertEquals(material, { wireframe: true, needsUpdate: true });
});

Deno.test("toy materials: every cached material and every later one draws as wireframe", () => {
  const { materials } = setup();
  const before = materials.acquire(FELT);
  materials.setWireframe(true);
  assert(materials.wireframe);
  assert(wireframeOf(before));
  const after = materials.acquire({ ...FELT, colorRef: "coral" });
  assert(wireframeOf(after), "a material created while wireframe is on inherits it");
  materials.setWireframe(false);
  assertFalse(wireframeOf(before));
  assertFalse(wireframeOf(after));
});

Deno.test("outline hulls and Paper Cutout hulls follow the switch, new hulls included", () => {
  const { hulls, cutoutHulls, target, cutoutMesh } = setup();
  const first = target(1, "character");
  hulls.update(first);
  const card = cutoutMesh();
  cutoutHulls.attach(card, 2);
  hulls.setWireframe(true);
  cutoutHulls.setWireframe(true);
  assert(wireframeOf(hulls.hullMaterialOf(first)!.material));
  assert(wireframeOf(cutoutHulls.hullMaterialOf(card)!.material));
  const second = target(2, "hazard"); // another hull material key
  hulls.update(second);
  assert(wireframeOf(hulls.hullMaterialOf(second)!.material));
  const later = cutoutMesh();
  cutoutHulls.attach(later, 2);
  assert(wireframeOf(cutoutHulls.hullMaterialOf(later)!.material));
  hulls.setWireframe(false);
  assertFalse(wireframeOf(hulls.hullMaterialOf(second)!.material));
});

Deno.test("the Renderer facade keeps the setting before start and projects nothing without a backend", () => {
  const renderer = new RendererFacade("low", 1);
  assertFalse(renderer.wireframe);
  renderer.setWireframe(true);
  assert(renderer.wireframe, "kept for the backend start() creates");
  const out = { x: 1, y: 2, depth: 3 };
  assertFalse(renderer.projectPoint({ x: 0, y: 0, z: 0 }, out));
  assertFalse(renderer.projectEntity({ id: 1 as never }, { x: 0, y: 0, z: 0 }, out));
  assertEquals(out, { x: 1, y: 2, depth: 3 });
});
