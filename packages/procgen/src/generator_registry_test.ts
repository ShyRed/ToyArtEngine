import { assert, assertEquals, assertThrows } from "@std/assert";
import { createSimulation, field, isToyArtError } from "@toyart/core";
import { defineGenerator } from "./generator.ts";
import { createGeneratorRegistry } from "./generator_registry.ts";
import { loadGenerators } from "./generators_loading.ts";
import { createProcgenPlugin } from "./procgen_plugin.ts";

const ring = defineGenerator({
  name: "testRing",
  version: 1,
  doc: "Test.",
  params: {
    count: field.integer({ default: 3, min: 1, max: 8 }),
    radius: field.number({ default: 2, min: 0, unit: "m" }),
  },
  run: (seed, params, input: string | undefined) => ({ seed, ...params, input }),
});

Deno.test("registry.run: params arrive validated with defaults filled; input is passed through", () => {
  const registry = createGeneratorRegistry([ring as never]);
  assertEquals(registry.run("testRing", 7), { seed: 7, count: 3, radius: 2, input: undefined });
  assertEquals(registry.run("testRing", 7, { count: 5 }, "in"), {
    seed: 7,
    count: 5,
    radius: 2,
    input: "in",
  });
});

Deno.test("registry.run: TAE7902 lists every param problem", () => {
  const registry = createGeneratorRegistry([ring as never]);
  const error = assertThrows(() => registry.run("testRing", 1, { count: 99, radius: -1 }));
  assert(isToyArtError(error, "TAE7902"));
  assert(error.message.includes("count"), error.message);
  assert(error.message.includes("radius"), error.message);
});

Deno.test("registry.get: TAE7901 with did-you-mean; has()", () => {
  const registry = createGeneratorRegistry([ring as never]);
  assert(registry.has("testRing"));
  assert(!registry.has("testRng"));
  const error = assertThrows(() => registry.get("testRng"));
  assert(isToyArtError(error, "TAE7901"));
  assert(error.message.includes("testRing"), error.message);
  assert(isToyArtError(assertThrows(() => registry.run("nope", 1)), "TAE7901"));
});

Deno.test("registry.register: TAE7903 for a different object with a taken name", () => {
  const registry = createGeneratorRegistry([ring as never]);
  const error = assertThrows(() => registry.register({ ...ring } as never));
  assert(isToyArtError(error, "TAE7903"));
  registry.register(ring as never); // the same object again is a no-op
  assert(
    isToyArtError(
      assertThrows(() => createGeneratorRegistry([ring, { ...ring }] as never)),
      "TAE7903",
    ),
  );
});

Deno.test("registry.list: name, version, doc sorted by name", () => {
  const zebra = defineGenerator({ ...ring, name: "zebra", version: 2, doc: "Z.", output: "mesh" });
  const registry = createGeneratorRegistry([zebra, ring] as never);
  assertEquals(registry.list(), [
    { name: "testRing", version: 1, doc: "Test.", output: "data" },
    { name: "zebra", version: 2, doc: "Z.", output: "mesh" },
  ]);
});

Deno.test("the procgen Plugin provides the Game's own Generators, then loadGenerators the shipped ones", async () => {
  const sim = createSimulation({ plugins: [createProcgenPlugin({ generators: [ring as never] })] });
  const registry = sim.world.resource("generators");
  assertEquals(registry.list().map((g) => g.name), ["testRing"]);
  await loadGenerators(sim.world);
  assertEquals(registry.list().map((g) => g.name), [
    "building",
    "cactus",
    "cutoutOutline",
    "decorScatter",
    "kitPiece",
    "mushroom",
    "plant",
    "rock",
    "rockStack",
    "scatterPoints",
    "terrainDressing",
    "testRing",
    "toyFigure",
    "toyPrimitive",
  ]);
  sim.dispose();
  // A name clash with a shipped Generator is caught when the Plugin is created.
  const clash = defineGenerator({ ...ring, name: "cutoutOutline" });
  assert(
    isToyArtError(
      assertThrows(() => createProcgenPlugin({ generators: [clash as never] })),
      "TAE7903",
    ),
  );
});
