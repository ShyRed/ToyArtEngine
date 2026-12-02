import { assert, assertAlmostEquals, assertEquals, assertNotEquals } from "@std/assert";
import { createGeneratorRegistry } from "../generator_registry.ts";
import { type GeneratedMesh, validateGeneratedMesh } from "../mesh/mesh_data.ts";
import { hashGeneratedMesh } from "../mesh/mesh_hash.ts";
import { building } from "./building_generator.ts";

const registry = createGeneratorRegistry([building as never]);
const run = (params: Record<string, unknown> = {}, input?: unknown, seed = 1) =>
  registry.run<GeneratedMesh>("building", seed, params, input);

Deno.test("the default cottage is one part with a door socket on the front", () => {
  const mesh = run();
  validateGeneratedMesh(mesh);
  assertEquals(mesh.parts.length, 1);
  assertEquals(mesh.parts[0].family, "clay");
  const door = mesh.sockets.find((socket) => socket.name === "door")!;
  assertEquals(door.normal, { x: 0, y: 0, z: 1 });
  assertAlmostEquals(door.position.z, 1.5, 1e-6);
  assertAlmostEquals(mesh.bounds.max.x, 1.65, 0.05); // roof overhang
});

Deno.test("building reads its Kit Set from input.recipes.kit", () => {
  const stone = {
    recipes: { kit: { params: { family: "felt", mainSlot: "mint", thickness: 0.3 } } },
  };
  const mesh = run({}, stone);
  assertEquals(mesh.parts.map((part) => part.family), ["felt"]);
  assertNotEquals(hashGeneratedMesh(mesh), hashGeneratedMesh(run()));
});

Deno.test("floors, roof shapes, chimney and windows change the building", () => {
  const tall = run({ floors: 3 });
  assert(tall.bounds.max.y > run().bounds.max.y + 2);
  const cone = run({ roof: "cone", chimney: false });
  const flat = run({ roof: "flat", chimney: false });
  assertNotEquals(hashGeneratedMesh(cone), hashGeneratedMesh(flat));
  assert(flat.bounds.max.y < run().bounds.max.y);
  const noWindows = run({ windowChance: 0 });
  const allWindows = run({ windowChance: 1 });
  assert(allWindows.parts[0].indices.length > noWindows.parts[0].indices.length);
});

Deno.test("roof and wall slots come from the params", () => {
  const mesh = run({ wallSlot: "lavender", roofSlot: "sky-blue", trimSlot: "dark-wood" });
  for (const slot of ["lavender", "sky-blue", "dark-wood"]) {
    assert(mesh.parts[0].slots.includes(slot), slot);
  }
});
