import { assertEquals, assertNotEquals } from "@std/assert";
import { materialKey, type MaterialKeyParts, roleClassOf } from "./material_key.ts";

const base: MaterialKeyParts = {
  family: "felt",
  colorRef: "felt-grass",
  roleClass: "environment",
  parallaxLayer: -1,
  rimScale: 1,
  kind: "solid",
};

Deno.test("materialKey joins the reference parts and quantizes rimScale to 0.05", () => {
  assertEquals(materialKey(base), "felt|felt-grass|environment|-1|1.00|solid");
  assertEquals(materialKey({ ...base, rimScale: 1.02 }), materialKey(base));
  assertNotEquals(materialKey({ ...base, rimScale: 1.05 }), materialKey(base));
  assertNotEquals(materialKey({ ...base, colorRef: "#76C255" }), materialKey(base));
});

Deno.test("roleClassOf: environment stays environment, every gameplay role is gameplay", () => {
  assertEquals(roleClassOf("environment"), "environment");
  for (const role of ["character", "player", "interactive", "collectible", "hazard"]) {
    assertEquals(roleClassOf(role), "gameplay", role);
  }
});

Deno.test("materialKey adds the map part only when a map is named (M04 §12.3)", () => {
  assertEquals(materialKey({ ...base, map: "" }), materialKey(base));
  const textured = { ...base, kind: "solidTextured", map: "texture.felt-dots" } as const;
  assertEquals(
    materialKey(textured),
    "felt|felt-grass|environment|-1|1.00|solidTextured|texture.felt-dots",
  );
  assertNotEquals(materialKey(textured), materialKey({ ...textured, map: "mesh.rug#0" }));
});
