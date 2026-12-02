import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { createGeneratorRegistry } from "../generator_registry.ts";
import { type GeneratedMesh, meshTriangleCount, validateGeneratedMesh } from "../mesh/mesh_data.ts";
import { outwardShare } from "../mesh/mesh_test_helpers.ts";
import { hashGeneratedMesh } from "../mesh/mesh_hash.ts";
import { kitPiece } from "./kit_piece_generator.ts";
import { KIT_PIECE_KINDS, SIDE_EAST, SIDE_WEST } from "./kit_piece_kinds.ts";

const registry = createGeneratorRegistry([kitPiece as never]);
const run = (params: Record<string, unknown>, seed = 1) =>
  registry.run<GeneratedMesh>("kitPiece", seed, params);

Deno.test("every piece kind and sides mask is a valid mesh within the cell and budget", () => {
  for (const piece of KIT_PIECE_KINDS) {
    for (let sides = 0; sides < 16; sides++) {
      const height = piece === "floor" || piece === "path" ? 0.2 : 1.2;
      const mesh = run({ piece, sides, height, variant: sides % 4 });
      validateGeneratedMesh(mesh);
      const triangles = meshTriangleCount(mesh);
      assert(triangles >= 12 && triangles <= 1200, `${piece} ${sides}: ${triangles} triangles`);
      assert(outwardShare(mesh.parts[0]) > 0.97, `${piece} ${sides} faces inwards`);
      assert(mesh.bounds.min.x >= -0.5 - 1e-5 && mesh.bounds.max.x <= 0.5 + 1e-5, piece);
      assert(mesh.bounds.min.z >= -0.5 - 1e-5 && mesh.bounds.max.z <= 0.5 + 1e-5, piece);
      assertAlmostEquals(mesh.bounds.min.y, 0, 0.02);
      assert(mesh.parts[0].sway.every((sway) => sway === 0));
    }
  }
});

Deno.test("flush sides reach the cell edge with a flat top", () => {
  const closed = run({ piece: "floor", sides: 0, cellSize: 2 });
  const open = run({ piece: "floor", sides: SIDE_EAST | SIDE_WEST, cellSize: 2 });
  assertAlmostEquals(open.bounds.max.x, 1, 1e-6);
  const topEdge = (mesh: GeneratedMesh) => {
    const p = mesh.parts[0].positions;
    let best = -Infinity;
    for (let i = 0; i < p.length; i += 3) if (p[i + 1] > 0.2 - 1e-6) best = Math.max(best, p[i]);
    return best;
  };
  assertAlmostEquals(topEdge(open), 1, 1e-6);
  assert(topEdge(closed) < 1 - 0.04);
});

Deno.test("walls with an opening carry trim and an opening socket", () => {
  for (const opening of ["door", "window"] as const) {
    const mesh = run({ piece: "wall", opening, height: 1.2, mainSlot: "cream", trimSlot: "wood" });
    validateGeneratedMesh(mesh);
    assertEquals(mesh.parts[0].slots, ["cream", "wood"]);
    const socket = mesh.sockets.find((s) => s.name === "opening");
    assert(socket !== undefined && socket.normal.z === 1, opening);
  }
  const plain = run({ piece: "wall", sides: SIDE_EAST | SIDE_WEST, height: 1.2 });
  assertEquals(plain.sockets.map((s) => s.name), [
    "north",
    "east",
    "south",
    "west",
    "top",
    "bottom",
  ]);
});

Deno.test("sockets sit on the edge midpoints at half height", () => {
  const mesh = run({ piece: "wall", height: 1, cellSize: 2 });
  const east = mesh.sockets.find((s) => s.name === "east")!;
  assertEquals(east.position, { x: 1, y: 0.5, z: 0 });
  assertEquals(mesh.sockets.find((s) => s.name === "top")!.position, { x: 0, y: 1, z: 0 });
});

Deno.test("ramps, stairs and roofs rise towards the north edge", () => {
  for (const piece of ["ramp", "stair", "roof"]) {
    const mesh = run({ piece, height: 1 });
    const p = mesh.parts[0].positions;
    let northTop = -Infinity, southTop = -Infinity;
    for (let i = 0; i < p.length; i += 3) {
      if (p[i + 2] < -0.3) northTop = Math.max(northTop, p[i + 1]);
      if (p[i + 2] > 0.3) southTop = Math.max(southTop, p[i + 1]);
    }
    assert(northTop > 0.8 && southTop < 0.6, `${piece}: north ${northTop}, south ${southTop}`);
  }
});

Deno.test("variant 0 is the plain shape; variants are seeded", () => {
  const a = hashGeneratedMesh(run({ piece: "path", variant: 1 }, 5));
  assertEquals(hashGeneratedMesh(run({ piece: "path", variant: 1 }, 5)), a);
  assert(hashGeneratedMesh(run({ piece: "path", variant: 2 }, 5)) !== a);
});
