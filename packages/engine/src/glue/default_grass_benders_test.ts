/**
 * Default Grass Benders (M21 §12.1): a Character with a Character Controller gets a `grassBender`
 * with default values; one that already has a bender keeps its own; other Entities get none.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createGame } from "../../mod.ts";

Deno.test("every Character with a Character Controller gets a default grassBender", async () => {
  const game = createGame({ headless: true });
  await game.start();
  try {
    const hero = game.world.spawn({ transform: {}, characterController: {} });
    const custom = game.world.spawn({
      transform: {},
      characterController: {},
      grassBender: { radius: 2, strength: 0.5 },
    });
    const prop = game.world.spawn({ transform: {} });
    game.step(1);
    assertEquals(hero.grassBender, { radius: 0.5, strength: 1 });
    assertEquals(custom.grassBender, { radius: 2, strength: 0.5 });
    assertEquals(prop.grassBender, undefined);
  } finally {
    game.stop();
  }
});
