import { assertEquals, assertMatch } from "@std/assert";
import { ENTRY_ID_PATTERN } from "@toyart/core";
import { createGame } from "@toyart/engine";
import { allocateStableId } from "./allocate_stable_id.ts";

Deno.test("allocateStableId picks the smallest free suffix past live and reserved ids", async () => {
  const game = createGame({ headless: true });
  await game.start();
  try {
    const world = game.world;
    assertEquals(allocateStableId(world, "Toy Crate"), "toy-crate-1");
    world.spawn({ uid: { value: "toy-crate-1" }, transform: {} });
    world.spawn({ uid: { value: "toy-crate-2/lid" }, transform: {} });
    assertEquals(allocateStableId(world, "toyCrate", new Set(["toy-crate-3"])), "toy-crate-4");
  } finally {
    game.stop();
  }
});

Deno.test("allocateStableId kebab-cases and cuts long or empty bases", async () => {
  const game = createGame({ headless: true });
  await game.start();
  try {
    const long = allocateStableId(game.world, "a".repeat(60));
    assertEquals(long.length, 40);
    assertMatch(long, ENTRY_ID_PATTERN);
    assertEquals(long.endsWith("-1"), true);
    assertEquals(allocateStableId(game.world, "!!!"), "entity-1");
    assertEquals(allocateStableId(game.world, "Root"), "root-1");
  } finally {
    game.stop();
  }
});
