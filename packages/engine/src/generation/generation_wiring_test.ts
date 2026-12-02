/**
 * The lazy generation code (M11 contract §2, §16.1): a Game that was created but not started has
 * only its own Generators and no Generator Presets; `start()` (the engine and procgen Plugins'
 * `load`) installs the shipped ones before the first Level; `game.generation.run()` loads the code
 * itself; the `engine.kitColliders` System builds nothing until the code is loaded.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { generatorsLoaded } from "@toyart/procgen";
import { createGame, defineGenerator, field } from "../../mod.ts";
import { loadedGeneration, loadGeneration } from "./generation_wiring.ts";

const pebbles = defineGenerator({
  name: "pebbles",
  version: 1,
  doc: "Test Generator.",
  params: { count: field.integer({ default: 2, min: 1, max: 4 }) },
  run: (_seed, { count }) => count,
});

Deno.test("a created Game has its own Generators only; start() installs the shipped ones", async () => {
  const game = createGame({ headless: true, generators: [pebbles] });
  try {
    assertEquals(game.generators.list().map((generator) => generator.name), ["pebbles"]);
    assertEquals(game.generation.recipes.list(), []);
    assertEquals(generatorsLoaded(game.world), false);
    await game.start();
    assert(generatorsLoaded(game.world));
    assert(loadedGeneration(game.world) !== null);
    assert(game.generators.has("plant") && game.generators.has("cutoutOutline"));
    assert(game.generation.recipes.has("kit.hedge"));
  } finally {
    game.stop();
  }
});

Deno.test("game.generation.run() loads the generation code when the Game was not started", async () => {
  const game = createGame({ headless: true });
  try {
    const output = await game.generation.run("rock.boulder", { seed: 3 });
    assert(output.meshes.length > 0);
    assert(generatorsLoaded(game.world));
  } finally {
    game.stop();
  }
});

Deno.test("Kit Grid colliders wait for the generation code, then appear", async () => {
  const game = createGame({ headless: true });
  try {
    game.world.spawn({
      transform: {},
      kitGrid: { kit: "kit.hedge", cells: [{ x: 0, y: 0, z: 0, piece: "auto", rotation: 0 }] },
    });
    const colliders = () =>
      game.world.entities.filter((entity) => entity.name?.value === "kitGrid collider").length;
    game.step(0); // one Frame without Ticks: the System runs in postRender
    assertEquals(colliders(), 0, "not loaded yet: the System does nothing");
    await loadGeneration(game.world);
    game.step(0);
    assertEquals(colliders(), 1);
  } finally {
    game.stop();
  }
});
