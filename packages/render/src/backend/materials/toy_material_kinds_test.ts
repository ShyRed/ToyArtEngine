/**
 * The M04 toy graph kinds (M04 §12.3, §12.4, §12.7): the mesh kinds (`solid`, `solidTextured`,
 * `placeholder`) read height and detail from `toyBindPosition`, other kinds keep `positionLocal`;
 * `solidTextured` samples its map; `placeholder` gets the `hazard` accent color written from the
 * palette. Uses the recording stand-in (no GPU).
 *
 * @module
 */

import { assert, assertEquals, assertStrictEquals } from "@std/assert";
import type { MaterialKeyParts } from "../../materials/material_key.ts";
import { styleFixture } from "../../materials/style_state_fixture.ts";
import { StyleUniforms } from "../style_uniforms.ts";
import { recordingThree, standIn } from "../three_stand_in.ts";
import type { Texture } from "../three_types.ts";
import { defineToyMaterialFactory } from "./material_class.ts";
import { graphKeyOf, isMeshKind, TOY_BIND_POSITION_ATTRIBUTE } from "./toy_material.ts";
import { ToyMaterials } from "./toy_materials.ts";
import { toyThree } from "./toy_three.ts";
import { createToySharedUniforms } from "./toy_uniforms.ts";

function spiedFactory() {
  const { three } = recordingThree();
  const tsl = three.TSL as unknown as Record<string, unknown>;
  const attributes: string[] = [];
  const textures: unknown[] = [];
  tsl.attribute = (name: string) => {
    attributes.push(name);
    return standIn();
  };
  tsl.texture = (value: unknown) => {
    textures.push(value);
    return standIn();
  };
  const toy = toyThree(three);
  const create = defineToyMaterialFactory(toy, createToySharedUniforms(three), {
    particle: null,
    tuft: null,
  });
  return { three, create, attributes, textures };
}

Deno.test("mesh kinds read toyBindPosition; cutouts keep positionLocal", () => {
  assert(isMeshKind("solid") && isMeshKind("solidTextured") && isMeshKind("placeholder"));
  assert(!isMeshKind("cutoutFront") && !isMeshKind("tuft"));
  for (const kind of ["solid", "solidTextured", "placeholder"] as const) {
    const { create, attributes } = spiedFactory();
    create(graphKeyOf("vinyl", kind, "full"));
    assert(attributes.includes(TOY_BIND_POSITION_ATTRIBUTE), kind);
  }
  const { create, attributes } = spiedFactory();
  create(graphKeyOf("vinyl", "cutoutEdge", "full"));
  assert(!attributes.includes(TOY_BIND_POSITION_ATTRIBUTE));
});

/** Textures sampled besides the bake map (M21 §11.2: every graph samples exactly one bake). */
function nonBakeTextures(textures: readonly unknown[]): unknown[] {
  return textures.filter((texture) => !(texture as { name?: string }).name?.startsWith("bake:"));
}

Deno.test("solidTextured samples its map; solid samples only its bake", () => {
  const { create, textures } = spiedFactory();
  const map = { colorSpace: "srgb" } as unknown as Texture;
  create(graphKeyOf("felt", "solidTextured", "full"), { map });
  assertEquals(nonBakeTextures(textures), [map]);
  const plain = spiedFactory();
  plain.create(graphKeyOf("felt", "solid", "full"));
  assertEquals(nonBakeTextures(plain.textures).length, 0);
  assertEquals(plain.textures.length, 1, "the neutral bake");
});

Deno.test("solidTextured uses the family's recipe; placeholder has none", () => {
  assertEquals(
    graphKeyOf("felt", "solidTextured", "lite").recipe,
    graphKeyOf("felt", "solid", "lite").recipe,
  );
  assertEquals(graphKeyOf("felt", "placeholder", "lite").recipe, "none");
});

Deno.test("the placeholder accent is the palette's hazard; other kinds have no accent", () => {
  const { three } = recordingThree();
  const uniforms = new StyleUniforms(three);
  const materials = new ToyMaterials(three, uniforms.shared);
  const parts: MaterialKeyParts = {
    family: "vinyl",
    colorRef: "cream",
    roleClass: "gameplay",
    parallaxLayer: -1,
    rimScale: 1,
    kind: "placeholder",
  };
  const placeholder = materials.acquireEntry(parts);
  const solid = materials.acquireEntry({ ...parts, kind: "solid" });
  assert(placeholder.accent !== null);
  assertEquals(solid.accent, null);
  const fixture = styleFixture("diorama");
  uniforms.upload(fixture.style, 1);
  materials.applyStyle(uniforms, fixture.style);
  const accent = placeholder.handle.uniforms.accentColor.value;
  const base = placeholder.handle.uniforms.baseColor.value;
  assert(accent.r !== base.r || accent.g !== base.g || accent.b !== base.b, "hazard ≠ cream");
});

Deno.test("a hot-reloaded texture swaps the map of the material keyed by its Asset ID", () => {
  const { three } = recordingThree();
  const uniforms = new StyleUniforms(three);
  const materials = new ToyMaterials(three, uniforms.shared);
  const parts: MaterialKeyParts = {
    family: "felt",
    colorRef: "cream",
    roleClass: "environment",
    parallaxLayer: -1,
    rimScale: 1,
    kind: "solidTextured",
    map: "texture.felt-dots",
  };
  const first = { colorSpace: "srgb" } as unknown as Texture;
  const reloaded = { colorSpace: "srgb" } as unknown as Texture;
  const entry = materials.acquireEntry(parts, "solidTextured", first);
  assertStrictEquals(materials.acquireEntry(parts, "solidTextured", first), entry);
  assertStrictEquals(entry.map, first);
  assertStrictEquals(materials.acquireEntry(parts, "solidTextured", reloaded), entry);
  assertStrictEquals(entry.map, reloaded, "same key, new texture");
  assertEquals(entry.references, 3);
});
