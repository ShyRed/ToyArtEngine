/**
 * Mesh Detail (M21 contract §10, §20.1; M23 §9.1): a flat plane is fully open, a cavity is
 * occluded, convex edges have positive curvature, wear follows convexity, the result is
 * deterministic, the mean AO error against a converged 256-ray reference is at most 0.023, and the
 * values are pinned to the Mesh Detail version.
 */

import { assert, assertEquals } from "@std/assert";
import { finishMesh } from "./finish_mesh.ts";
import { computeMeshDetail, traceMeshDetail } from "./mesh_detail.ts";
import { MESH_DETAIL_VERSION } from "./mesh_detail_version.ts";
import { type GeneratedMesh, MESH_DETAIL_STRIDE, type MeshData } from "./mesh_data.ts";
import { generatedMesh, transformMesh } from "./mesh_ops.ts";
import { blob } from "./primitives/blob.ts";
import { roundedBox } from "./primitives/rounded_box.ts";
import { quadMesh } from "./mesh_test_helpers.ts";

/** Mean AO error allowed against the 256-ray reference (M23 §9.1; M21 held it under 0.04). */
const MAX_MEAN_AO_ERROR = 0.023;

function channel(part: MeshData, offset: number): number[] {
  const out: number[] = [];
  for (let i = offset; i < part.detail.length; i += MESH_DETAIL_STRIDE) out.push(part.detail[i]);
  return out;
}

function withFreshDetail(mesh: GeneratedMesh): GeneratedMesh {
  return {
    ...mesh,
    parts: mesh.parts.map((part) => ({ ...part, detail: new Float32Array(part.detail.length) })),
  };
}

Deno.test("a flat plane is fully open, flat and unworn", () => {
  const mesh = withFreshDetail(generatedMesh([transformMesh(quadMesh(), { scale: 4 })]));
  computeMeshDetail(mesh);
  const part = mesh.parts[0];
  for (const ao of channel(part, 0)) assert(ao > 0.999, `ao ${ao}`);
  for (const curvature of channel(part, 1)) assertEquals(curvature, 0);
  for (const wear of channel(part, 2)) assertEquals(wear, 0);
  for (const reserved of channel(part, 3)) assertEquals(reserved, 0);
});

Deno.test("a box on a plane darkens the plane around its foot (the other part occludes)", () => {
  const floor = transformMesh(quadMesh("felt", "grass"), { scale: 4 });
  const box = roundedBox({ slot: "cream", family: "clay", size: { x: 1, y: 1, z: 1 }, radius: 0 });
  const mesh = finishMesh([floor, box]);
  const plane = mesh.parts.find((part) => part.family === "felt")!;
  // The quad's four corners are 2 m from the box center; add an inner ring by a finer plane.
  const corners = channel(plane, 0);
  assert(corners.every((ao) => ao > 0.95), `corners ${corners}`);
  const fine = transformMesh(gridPlane(16, 4), {});
  const withBox = finishMesh([fine, box]);
  const fineAo = withBox.parts.find((part) => part.family === "felt")!;
  let near = 1;
  let far = 0;
  for (let v = 0; v < fineAo.positions.length / 3; v++) {
    const x = fineAo.positions[v * 3], z = fineAo.positions[v * 3 + 2];
    const distance = Math.max(Math.abs(x), Math.abs(z));
    const ao = fineAo.detail[v * MESH_DETAIL_STRIDE];
    if (distance > 0.5 && distance < 0.8) near = Math.min(near, ao);
    if (distance > 1.9) far = Math.max(far, ao);
  }
  assert(near < 0.85, `near the box ${near}`);
  assert(far > 0.95, `far from the box ${far}`);
});

Deno.test("the ground plane occludes the foot of a wall and the box's own top stays open", () => {
  const box = roundedBox({ slot: "cream", family: "clay", size: { x: 1, y: 2, z: 1 }, radius: 0 });
  const mesh = finishMesh([box]);
  const part = mesh.parts[0];
  let bottomSide = 1;
  let top = 0;
  for (let v = 0; v < part.positions.length / 3; v++) {
    const y = part.positions[v * 3 + 1], ny = part.normals[v * 3 + 1];
    const ao = part.detail[v * MESH_DETAIL_STRIDE];
    if (y < 1e-6 && Math.abs(ny) < 0.5) bottomSide = Math.min(bottomSide, ao);
    if (y > 2 - 1e-6 && ny > 0.5) top = Math.max(top, ao);
  }
  assert(bottomSide < 0.8, `bottom of a side ${bottomSide}`);
  assert(top > 0.99, `top ${top}`);
});

Deno.test("convex edges have positive curvature and a sphere is uniformly convex", () => {
  const box = roundedBox({
    slot: "cream",
    family: "clay",
    size: { x: 1, y: 1, z: 1 },
    radius: 0.1,
  });
  const mesh = finishMesh([box]);
  const curvature = channel(mesh.parts[0], 1);
  assert(Math.max(...curvature) > 0.3, `max ${Math.max(...curvature)}`);
  assert(curvature.every((k) => k > -1e-3), "a convex box has no concave vertex");
  const sphere = finishMesh([
    blob({ slot: "cream", family: "clay", radius: 0.5, noise: 0, seed: 1 }),
  ]);
  const sphereCurvature = channel(sphere.parts[0], 1);
  const expected = Math.tanh(0.1 / 0.5);
  for (const k of sphereCurvature) assert(Math.abs(k - expected) < 0.08, `sphere ${k}`);
});

Deno.test("wear only appears on convex edges and stays within 0..1", () => {
  const box = roundedBox({
    slot: "cream",
    family: "clay",
    size: { x: 2, y: 2, z: 2 },
    radius: 0.08,
  });
  const mesh = finishMesh([box], [], { seed: 5 });
  const part = mesh.parts[0];
  const wear = channel(part, 2);
  const curvature = channel(part, 1);
  assert(wear.some((w) => w > 0.05), "some edge wear");
  wear.forEach((w, i) => {
    assert(w >= 0 && w <= 1);
    if (curvature[i] < 0.25) assertEquals(w, 0);
  });
});

Deno.test("computeMeshDetail is deterministic and the seed only moves wear", () => {
  const make = () =>
    withFreshDetail(generatedMesh([
      roundedBox({ slot: "cream", family: "clay", size: { x: 1, y: 0.5, z: 2 }, radius: 0.1 }),
      blob({ slot: "moss", family: "felt", radius: 0.4, noise: 0.2, seed: 3 }),
    ]));
  const a = make(), b = make(), c = make();
  computeMeshDetail(a, { seed: 1 });
  computeMeshDetail(b, { seed: 1 });
  computeMeshDetail(c, { seed: 2 });
  for (let part = 0; part < a.parts.length; part++) {
    assertEquals([...a.parts[part].detail], [...b.parts[part].detail]);
    assertEquals(channel(a.parts[part], 1), channel(c.parts[part], 1));
  }
});

Deno.test("finishMesh never writes a part the caller holds", () => {
  const box = roundedBox({ slot: "cream", family: "clay", size: { x: 1, y: 1, z: 1 }, radius: 0 });
  const before = [...box.detail];
  finishMesh([box]);
  assertEquals([...box.detail], before);
});

/** A flat `cells` × `cells` grid of `sizeM` meters in the XZ plane, facing +Y, family felt. */
function gridPlane(cells: number, sizeM: number): MeshData {
  const vertices = (cells + 1) * (cells + 1);
  const positions = new Float32Array(vertices * 3);
  const normals = new Float32Array(vertices * 3);
  const uvs = new Float32Array(vertices * 2);
  const detail = new Float32Array(vertices * MESH_DETAIL_STRIDE);
  for (let z = 0; z <= cells; z++) {
    for (let x = 0; x <= cells; x++) {
      const v = z * (cells + 1) + x;
      positions[v * 3] = (x / cells - 0.5) * sizeM;
      positions[v * 3 + 2] = (z / cells - 0.5) * sizeM;
      normals[v * 3 + 1] = 1;
      detail[v * MESH_DETAIL_STRIDE] = 1;
    }
  }
  const indices: number[] = [];
  for (let z = 0; z < cells; z++) {
    for (let x = 0; x < cells; x++) {
      const a = z * (cells + 1) + x, b = a + 1, c = a + cells + 1, d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  return {
    positions,
    normals,
    uvs,
    slotIndices: new Uint8Array(vertices),
    shade: new Float32Array(vertices).fill(1),
    sway: new Float32Array(vertices),
    indices: new Uint32Array(indices),
    slots: ["grass"],
    family: "felt",
    detail,
    bake: null,
  };
}

Deno.test("the default ray count is within 0.023 mean AO error of a converged 256-ray reference", () => {
  const stones = [0, 1, 2].map((seed) =>
    transformMesh(
      blob({ slot: "stone", family: "clay", radius: 0.3, noise: 0.2, seed, detail: 2 }),
      { position: { x: seed * 0.45 - 0.45, y: 0.25, z: 0 } },
    )
  );
  const slab = roundedBox({
    slot: "wood",
    family: "wood",
    size: { x: 2, y: 0.1, z: 1 },
    radius: 0.03,
  });
  const aoWith = (rays: number | undefined, openProbe: boolean) => {
    const mesh = withFreshDetail(generatedMesh([...stones, slab]));
    traceMeshDetail(mesh, rays === undefined ? {} : { rays }, openProbe);
    return mesh.parts.flatMap((part) => channel(part, 0));
  };
  // M23 §9.1: the reference traces all 256 rays of every vertex (with the open probe it would call
  // a vertex open after its first few rays). Measured: 0.0197 at the default 12 rays.
  const reference = aoWith(256, false);
  const errorOf = (ao: number[]) =>
    ao.reduce((sum, value, i) => sum + Math.abs(value - reference[i]), 0) / ao.length;
  const byDefault = errorOf(aoWith(undefined, true));
  assert(byDefault <= MAX_MEAN_AO_ERROR, `mean AO error ${byDefault}`);
  assert(errorOf(aoWith(24, true)) < byDefault, "more rays come closer");
});

Deno.test("Mesh Detail values are pinned to MESH_DETAIL_VERSION", () => {
  // FNV-1a of every detail byte of the stones-and-slab mesh at version 2 (M23 §9.1). A change here
  // changes generated meshes: bump MESH_DETAIL_VERSION (Generation Cache keys carry it), then
  // update the hashes.
  assertEquals(MESH_DETAIL_VERSION, 2);
  const stones = [0, 1, 2].map((seed) =>
    transformMesh(
      blob({ slot: "stone", family: "clay", radius: 0.3, noise: 0.2, seed, detail: 2 }),
      { position: { x: seed * 0.45 - 0.45, y: 0.25, z: 0 } },
    )
  );
  const slab = roundedBox({
    slot: "wood",
    family: "wood",
    size: { x: 2, y: 0.1, z: 1 },
    radius: 0.03,
  });
  const hashOf = (seed: number) => {
    const mesh = withFreshDetail(generatedMesh([...stones, slab]));
    computeMeshDetail(mesh, { seed });
    let hash = 0x811c9dc5;
    for (const part of mesh.parts) {
      const bytes = new Uint8Array(
        part.detail.buffer,
        part.detail.byteOffset,
        part.detail.byteLength,
      );
      for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, "0");
  };
  assertEquals(hashOf(0), "28b47044");
  assertEquals(hashOf(3), "740d5bd6");
});
