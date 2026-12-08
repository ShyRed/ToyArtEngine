import { assertEquals } from "@std/assert";
import { hashGeneratedMesh } from "../mesh/mesh_hash.ts";
import { decodeGeneratedFigure, encodeGeneratedFigure } from "./figure_codec.ts";
import { buildToyFigure } from "./toy_figure_generator.ts";
import { randomToyFigureSpec } from "./toy_figure_rules.ts";

Deno.test("a figure survives the cache codec byte for byte", () => {
  const figure = buildToyFigure(randomToyFigureSpec(11, "humanoid"), 11);
  const bytes = encodeGeneratedFigure(figure);
  const decoded = decodeGeneratedFigure(bytes)!;
  assertEquals(hashGeneratedMesh(decoded.mesh), hashGeneratedMesh(figure.mesh));
  assertEquals(decoded.skinIndices, figure.skinIndices);
  assertEquals(decoded.skinWeights, figure.skinWeights);
  assertEquals(decoded.bones, figure.bones);
  assertEquals(
    [decoded.hipsHeight, decoded.faceQuad, decoded.triangles],
    [figure.hipsHeight, figure.faceQuad, figure.triangles],
  );
  assertEquals(encodeGeneratedFigure(decoded), bytes);
});

Deno.test("bytes that are not a figure decode to null", () => {
  assertEquals(decodeGeneratedFigure(new Uint8Array([1, 2, 3])), null);
  const json = new TextEncoder().encode(JSON.stringify({ version: 999 }));
  const bytes = new Uint8Array(4 + json.length);
  new DataView(bytes.buffer).setUint32(0, json.length, true);
  bytes.set(json, 4);
  assertEquals(decodeGeneratedFigure(bytes), null);
});
