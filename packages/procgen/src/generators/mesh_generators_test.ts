import { assertEquals } from "@std/assert";
import { createGeneratorRegistry } from "../generator_registry.ts";
import { MESH_GENERATORS } from "./mesh_generators.ts";

Deno.test("MESH_GENERATORS lists the six M11 Generators at version 1 with their outputs", () => {
  assertEquals(
    MESH_GENERATORS.map((generator) => `${generator.id}:${generator.output}`),
    [
      "toyPrimitive@1:mesh",
      "kitPiece@1:mesh",
      "building@1:mesh",
      "plant@1:mesh",
      "rock@1:mesh",
      "decorScatter@1:points",
    ],
  );
  assertEquals(MESH_GENERATORS.find((g) => g.name === "building")!.recipeParams, ["kit"]);
  createGeneratorRegistry(MESH_GENERATORS); // names are unique (no TAE7903)
});
