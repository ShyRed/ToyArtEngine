/**
 * One edge highlight per pixel (M21 §10): the `generated` kind takes its painted edge highlight
 * from the mesh detail's curvature only; every other kind keeps the screen-space one. Uses the
 * recording stand-in (no GPU).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { recordingThree, standIn } from "../three_stand_in.ts";
import { defineToyMaterialFactory } from "./material_class.ts";
import { edgeHighlightSource } from "./detail_term.ts";
import { graphKeyOf, type ToyGraphKind } from "./toy_material.ts";
import { toyThree } from "./toy_three.ts";
import { TOY_DETAIL_ATTRIBUTE } from "./toy_attributes.ts";
import { createToySharedUniforms } from "./toy_uniforms.ts";

/** Builds one graph and counts its screen-space highlight (`fwidth`) and `toyDetail` reads. */
function edgeSources(kind: ToyGraphKind): { screenSpace: number; meshDetail: number } {
  const { three } = recordingThree();
  const tsl = three.TSL as unknown as Record<string, unknown>;
  const counts = { screenSpace: 0, meshDetail: 0 };
  tsl.fwidth = () => {
    counts.screenSpace++;
    return standIn();
  };
  tsl.attribute = (name: string) => {
    if (name === TOY_DETAIL_ATTRIBUTE) counts.meshDetail++;
    return standIn();
  };
  const create = defineToyMaterialFactory(toyThree(three), createToySharedUniforms(three), {
    particle: null,
    tuft: null,
  });
  create(graphKeyOf("clay", kind, "full"));
  return counts;
}

Deno.test("edgeHighlightSource: generated meshes use the mesh detail, the rest screen space", () => {
  assertEquals(edgeHighlightSource("generated"), "meshDetail");
  for (const kind of ["solid", "solidTextured", "cutoutFront", "tuft", "generatedInstanced"]) {
    assertEquals(edgeHighlightSource(kind), "screenSpace", kind);
  }
});

Deno.test("a generated graph has no screen-space edge highlight, others no toyDetail read", () => {
  const generated = edgeSources("generated");
  assertEquals(generated.screenSpace, 0, "no second (screen-space) highlight");
  assertEquals(generated.meshDetail, 1, "the curvature highlight from toyDetail");
  for (const kind of ["solid", "generatedInstanced"] as const) {
    const counts = edgeSources(kind);
    assertEquals(counts.meshDetail, 0, kind);
    assertEquals(counts.screenSpace > 0, true, kind);
  }
});
