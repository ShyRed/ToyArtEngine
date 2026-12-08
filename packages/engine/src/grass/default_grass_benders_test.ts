/**
 * Default Grass Benders (M21 §12.1): a Character with a Character Controller gets a `grassBender`
 * with default values; one that already has a bender keeps its own; other Entities get none. A
 * Level save leaves a default bender out and keeps a changed one.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { levelDocumentFromWorld, type LevelDocument } from "@toyart/world";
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

Deno.test("a Level save leaves the default grassBender out and keeps a changed one", async () => {
  const game = createGame({ headless: true });
  await game.start();
  try {
    game.world.spawn({ uid: { value: "hero" }, transform: {}, characterController: {} });
    game.world.spawn({
      uid: { value: "custom" },
      transform: {},
      characterController: {},
      grassBender: { radius: 2 },
    });
    game.step(1);
    const base = {
      type: "level",
      formatVersion: 5,
      name: "benders",
      componentVersions: {},
      entities: [],
    } as unknown as LevelDocument;
    const saved = levelDocumentFromWorld(game.world, { base });
    const byId = new Map(saved.entities.map((entry) => [String(entry.id), entry]));
    assertEquals((byId.get("hero") as Record<string, unknown>).grassBender, undefined);
    assertEquals((byId.get("custom") as Record<string, unknown>).grassBender, { radius: 2 });
  } finally {
    game.stop();
  }
});
