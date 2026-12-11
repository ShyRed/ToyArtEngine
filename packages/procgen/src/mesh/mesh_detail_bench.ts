/**
 * Mesh Detail bench (M21 contract §10, §20.1; `deno task bench`): `computeMeshDetail` on a
 * 6 000-vertex mesh of two parts (a lumpy rock pile and a bevelled slab it stands on). The budget
 * is ≤ 4 ms on the reference machine (M23 contract §9.1): `bench:check` holds the mean, converted
 * by the run's calibration, to `limits.benchmarks.absoluteMs` in `tools/perf/budgets.json`. The
 * setup asserts the vertex count so the bench keeps measuring the budgeted size.
 *
 * @module
 */

import { computeMeshDetail } from "./mesh_detail.ts";
import { type GeneratedMesh, type MeshData, meshVertexCount } from "./mesh_data.ts";
import { generatedMesh, mergeMeshes, transformMesh } from "./mesh_ops.ts";
import { blob } from "./primitives/blob.ts";
import { roundedBox } from "./primitives/rounded_box.ts";

/** The vertex count the budget is stated for. */
const BUDGET_VERTICES = 6000;

function benchMesh(): GeneratedMesh {
  const rocks: MeshData[] = [];
  for (let i = 0; i < 9; i++) {
    const stone = blob({
      slot: "stone",
      family: "clay",
      radius: 0.35,
      noise: 0.2,
      seed: i,
      detail: 3,
    });
    rocks.push(transformMesh(stone, {
      position: { x: (i % 3 - 1) * 0.6, y: 0.1 + Math.floor(i / 3) * 0.25, z: (i % 2) * 0.3 },
    }));
  }
  const slab = roundedBox({
    slot: "wood",
    family: "wood",
    size: { x: 3, y: 0.1, z: 2 },
    radius: 0.04,
  });
  return generatedMesh([mergeMeshes(rocks), slab]);
}

const mesh = benchMesh();
const vertices = mesh.parts.reduce((sum, part) => sum + meshVertexCount(part), 0);
if (Math.abs(vertices - BUDGET_VERTICES) > BUDGET_VERTICES * 0.1) {
  throw new Error(`mesh_detail_bench: ${vertices} vertices, expected about ${BUDGET_VERTICES}`);
}

Deno.bench("computeMeshDetail, 6 000 vertices in two parts (budget 4 ms)", () => {
  computeMeshDetail(mesh);
});
