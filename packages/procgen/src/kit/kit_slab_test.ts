import { assertAlmostEquals, assertEquals } from "@std/assert";
import { validateMeshData } from "../mesh/mesh_data.ts";
import { boundsOf } from "../mesh/mesh_ops.ts";
import { kitSlab } from "./kit_slab.ts";

const slab = (flush = {}) =>
  kitSlab({
    min: { x: -1, y: 0.5, z: -0.5 },
    max: { x: 1, y: 1, z: 0.5 },
    radius: 0.1,
    segments: 3,
    slot: "cream",
    family: "clay",
    flush,
  });

Deno.test("kitSlab fills its corners exactly", () => {
  const mesh = slab();
  validateMeshData(mesh);
  const bounds = boundsOf([mesh]);
  assertEquals([bounds.min.x, bounds.min.y, bounds.min.z], [-1, 0.5, -0.5]);
  assertAlmostEquals(bounds.max.x, 1, 1e-6);
  assertAlmostEquals(bounds.max.y, 1, 1e-6);
});

Deno.test("a flush side keeps the top flat up to the side plane", () => {
  const topReach = (mesh: ReturnType<typeof slab>) => {
    let reach = -Infinity;
    for (let i = 0; i < mesh.positions.length; i += 3) {
      if (mesh.positions[i + 1] > 1 - 1e-6) reach = Math.max(reach, mesh.positions[i]);
    }
    return reach;
  };
  assertAlmostEquals(topReach(slab({ xMax: true })), 1, 1e-6);
  assertAlmostEquals(topReach(slab()), 0.9, 1e-6);
});
