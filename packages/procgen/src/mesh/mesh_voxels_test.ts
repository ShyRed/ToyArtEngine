/**
 * The Mesh Detail voxel grid and welds (M21 §10): the unrolled chamfer pass and the spatial-hash
 * weld are speed rewrites, so they must give exactly what the straightforward forms give (a
 * neighbour table, a `Map` of weld keys); the pinned Generator hashes depend on it.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { vertexCurvature, weldVertices } from "./mesh_curvature.ts";
import type { MeshData } from "./mesh_data.ts";
import { mergeMeshes, transformMesh } from "./mesh_ops.ts";
import { voxelizeParts } from "./mesh_voxels.ts";
import { blob } from "./primitives/blob.ts";
import { roundedBox } from "./primitives/rounded_box.ts";

/** A rock pile on a slab: welded seams (the box) and open, curved surfaces (the blobs). */
function pile(): MeshData[] {
  const rocks: MeshData[] = [];
  for (let i = 0; i < 3; i++) {
    const stone = blob({
      slot: "stone",
      family: "clay",
      radius: 0.3,
      noise: 0.2,
      seed: i,
      detail: 2,
    });
    rocks.push(transformMesh(stone, { position: { x: i * 0.5 - 0.5, y: 0.3, z: 0 } }));
  }
  const slab = roundedBox({
    slot: "wood",
    family: "wood",
    size: { x: 2, y: 0.1, z: 1 },
    radius: 0.03,
  });
  return [mergeMeshes(rocks), slab];
}

function boundsOf(parts: readonly MeshData[]) {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const part of parts) {
    for (let i = 0; i < part.positions.length; i += 3) {
      for (let axis = 0; axis < 3; axis++) {
        min[axis] = Math.min(min[axis], part.positions[i + axis]);
        max[axis] = Math.max(max[axis], part.positions[i + axis]);
      }
    }
  }
  return { min, max };
}

/** The table-driven two-pass chamfer (weights 1, √2, √3 as float32) the unrolled pass replaced. */
function referenceChamfer(d: Float32Array, nx: number, ny: number, nz: number): void {
  const offsets: number[] = [];
  const weights: number[] = [];
  for (let dz = -1; dz <= 0; dz++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dz === 0 && (dy > 0 || (dy === 0 && dx >= 0))) continue;
        offsets.push((dz * ny + dy) * nx + dx);
        const axes = (dx !== 0 ? 1 : 0) + (dy !== 0 ? 1 : 0) + (dz !== 0 ? 1 : 0);
        weights.push(Math.fround(Math.sqrt(axes)));
      }
    }
  }
  const pass = (sign: number, z0: number, y0: number, x0: number) => {
    for (let z = z0; z >= 1 && z < nz - 1; z += sign) {
      for (let y = y0; y >= 1 && y < ny - 1; y += sign) {
        for (let x = x0; x >= 1 && x < nx - 1; x += sign) {
          const index = (z * ny + y) * nx + x;
          let best = d[index];
          if (best === 0) continue;
          for (let k = 0; k < offsets.length; k++) {
            const candidate = d[index + sign * offsets[k]] + weights[k];
            if (candidate < best) best = candidate;
          }
          d[index] = best;
        }
      }
    }
  };
  pass(1, 1, 1, 1);
  pass(-1, nz - 2, ny - 2, nx - 2);
  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        if (x === 0 || y === 0 || z === 0 || x === nx - 1 || y === ny - 1 || z === nz - 1) {
          d[(z * ny + y) * nx + x] = 1;
        }
      }
    }
  }
}

Deno.test("the unrolled chamfer gives the table-driven distance field exactly", () => {
  const parts = pile();
  const { min, max } = boundsOf(parts);
  const grid = voxelizeParts(parts, min, max, 24);
  // Re-derive the field from the occupied cells with the reference pass.
  const reference = new Float32Array(grid.distance.length).fill(Infinity);
  for (let i = 0; i < reference.length; i++) if (grid.distance[i] === 0) reference[i] = 0;
  referenceChamfer(reference, grid.nx, grid.ny, grid.nz);
  assertEquals(grid.distance, reference);
});

/** The `Map` weld the spatial hash replaced (same quantization, ids in first-seen order). */
function referenceWeld(p: Float32Array): number[] {
  let minX = Infinity, minY = Infinity, minZ = Infinity, extent = 0;
  for (let i = 0; i < p.length; i += 3) {
    minX = Math.min(minX, p[i]);
    minY = Math.min(minY, p[i + 1]);
    minZ = Math.min(minZ, p[i + 2]);
  }
  for (let i = 0; i < p.length; i += 3) {
    extent = Math.max(extent, p[i] - minX, p[i + 1] - minY, p[i + 2] - minZ);
  }
  const step = Math.max(1e-3, extent / 131071);
  const byKey = new Map<string, number>();
  const ids: number[] = [];
  for (let i = 0; i < p.length; i += 3) {
    const key = [p[i] - minX, p[i + 1] - minY, p[i + 2] - minZ]
      .map((value) => Math.round(value / step)).join(",");
    if (!byKey.has(key)) byKey.set(key, byKey.size);
    ids.push(byKey.get(key)!);
  }
  return ids;
}

Deno.test("the spatial-hash weld gives the Map weld's ids; curvature is shared per weld", () => {
  for (const part of pile()) {
    const { ids, count } = weldVertices(part.positions, part.positions.length / 3);
    const reference = referenceWeld(part.positions);
    assertEquals([...ids], reference);
    assertEquals(count, new Set(reference).size);
    const curvature = new Float32Array(ids.length);
    vertexCurvature(part, curvature);
    for (let v = 1; v < ids.length; v++) {
      const first = ids.indexOf(ids[v]);
      assertEquals(curvature[v], curvature[first], `vertex ${v}`);
    }
  }
});
