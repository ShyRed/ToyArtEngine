import { assertEquals } from "@std/assert";
import { createGeneratorRegistry } from "../generator_registry.ts";
import { MESH_GENERATORS } from "./mesh_generators.ts";

Deno.test("MESH_GENERATORS lists the M11 Generators and the M21 nature Generators with their versions and outputs", () => {
  assertEquals(
    MESH_GENERATORS.map((generator) => `${generator.id}:${generator.output}`),
    [
      "toyPrimitive@1:mesh",
      "kitPiece@2:mesh",
      "building@1:mesh",
      "plant@2:mesh",
      "rock@1:mesh",
      "decorScatter@1:points",
      "mushroom@1:mesh",
      "cactus@1:mesh",
      "rockStack@1:mesh",
    ],
  );
  assertEquals(MESH_GENERATORS.find((g) => g.name === "building")!.recipeParams, ["kit"]);
  createGeneratorRegistry(MESH_GENERATORS); // names are unique (no TAE7903)
});
