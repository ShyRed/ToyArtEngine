/**
 * Test-only helpers for mesh tests: winding checks and small fixtures.
 *
 * @module
 */

import { MeshBuilder } from "./mesh_builder.ts";
import type { MeshData } from "./mesh_data.ts";

/**
 * The share (0..1) of non-degenerate triangles whose geometric normal (counter-clockwise) points
 * the same way as the average of their vertex normals.
 */
export function outwardShare(mesh: MeshData): number {
  const p = mesh.positions;
  const n = mesh.normals;
  let counted = 0;
  let outward = 0;
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const [a, b, c] = [mesh.indices[t] * 3, mesh.indices[t + 1] * 3, mesh.indices[t + 2] * 3];
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx;
    if (Math.hypot(gx, gy, gz) < 1e-10) continue;
    const nx = n[a] + n[b] + n[c], ny = n[a + 1] + n[b + 1] + n[c + 1];
    const nz = n[a + 2] + n[b + 2] + n[c + 2];
    counted++;
    if (gx * nx + gy * ny + gz * nz > 0) outward++;
  }
  return counted === 0 ? 1 : outward / counted;
}

/** A unit quad in the XZ plane facing +Y, one slot, for op tests. */
export function quadMesh(family = "clay", slot = "cream"): MeshData {
  const builder = new MeshBuilder({ family });
  const s = builder.slot(slot);
  const up = { x: 0, y: 1, z: 0 };
  const a = builder.vertex({ x: -0.5, y: 0, z: 0.5 }, up, { x: 0, y: 0 }, s);
  const b = builder.vertex({ x: 0.5, y: 0, z: 0.5 }, up, { x: 1, y: 0 }, s);
  const c = builder.vertex({ x: 0.5, y: 0, z: -0.5 }, up, { x: 1, y: 1 }, s);
  const d = builder.vertex({ x: -0.5, y: 0, z: -0.5 }, up, { x: 0, y: 1 }, s);
  builder.quad(a, b, c, d);
  return builder.build();
}
