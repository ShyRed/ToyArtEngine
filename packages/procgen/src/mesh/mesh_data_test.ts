import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, type ToyArtError } from "@toyart/core";
import {
  type GeneratedMesh,
  meshTriangleCount,
  meshVertexCount,
  neutralMeshDetail,
  validateGeneratedMesh,
  validateMeshData,
} from "./mesh_data.ts";
import { quadMesh } from "./mesh_test_helpers.ts";

function tae7910(run: () => void): ToyArtError {
  const error = assertThrows(run);
  assert(isToyArtError(error) && error.code === "TAE7910", String(error));
  return error;
}

Deno.test("counts vertices and triangles", () => {
  const quad = quadMesh();
  assertEquals(meshVertexCount(quad), 4);
  const mesh: GeneratedMesh = {
    parts: [quad, quadMesh("wood")],
    sockets: [],
    bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
  };
  assertEquals(meshTriangleCount(mesh), 4);
  validateGeneratedMesh(mesh);
});

Deno.test("validateMeshData lists every problem in one TAE7910", () => {
  const quad = quadMesh();
  const broken = {
    ...quad,
    normals: new Float32Array([0, 2, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
    uvs: new Float32Array(2),
    shade: new Float32Array([1, NaN, 1, 1]),
    indices: new Uint32Array([0, 1, 9]),
    slotIndices: new Uint8Array([0, 0, 3, 0]),
  };
  const error = tae7910(() => validateMeshData(broken));
  const paths = error.problems.map((problem) => problem.path).sort();
  assertEquals(paths, ["indices", "normals", "shade", "slotIndices", "uvs"]);
});

Deno.test("validateMeshData refuses empty and oversized slot tables", () => {
  tae7910(() => validateMeshData({ ...quadMesh(), slots: [] }));
  const many = Array.from({ length: 256 }, (_, i) => `slot-${i}`);
  tae7910(() => validateMeshData({ ...quadMesh(), slots: many }));
});

Deno.test("validateGeneratedMesh checks parts, families and sockets", () => {
  const bounds = { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } };
  tae7910(() => validateGeneratedMesh({ parts: [], sockets: [], bounds }));
  tae7910(() => validateGeneratedMesh({ parts: [quadMesh(), quadMesh()], sockets: [], bounds }));
  const five = ["a", "b", "c", "d", "e"].map((family) => quadMesh(family));
  tae7910(() => validateGeneratedMesh({ parts: five, sockets: [], bounds }));
  const socket = { name: "top", position: { x: 0, y: 1, z: 0 }, normal: { x: 0, y: 2, z: 0 } };
  tae7910(() => validateGeneratedMesh({ parts: [quadMesh()], sockets: [socket], bounds }));
});

Deno.test("built meshes carry neutral detail and no bake; validation checks both", () => {
  const quad = quadMesh();
  assertEquals([...quad.detail], [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
  assertEquals(quad.bake, null);
  assertEquals([...neutralMeshDetail(2)], [1, 0, 0, 0, 1, 0, 0, 0]);
  tae7910(() => validateMeshData({ ...quad, detail: new Float32Array(3) }));
  tae7910(() => validateMeshData({ ...quad, detail: quad.detail.map(() => NaN) }));
  tae7910(() => validateMeshData({ ...quad, bake: { recipe: "grain", seed: -2 } }));
  validateMeshData({ ...quad, bake: { recipe: "grain", seed: 2 } });
});
