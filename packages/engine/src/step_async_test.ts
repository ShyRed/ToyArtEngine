/**
 * `game.stepAsync` (WLD-02, D10, M04 §6.6, §14.1, §17.3): a headless route through a `levelPortal`
 * into a Level loaded by Asset ID runs exactly the requested Ticks and ends with the same Tick count,
 * Level and State Hash as a browser-style loop (Frames through `advance`, Ticks held while the Level
 * loads, the load finishing between Frames). A Level that fails to load rejects `stepAsync` with the
 * load error and keeps the current Level.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import { createGame, type HeadlessGame, isToyArtError, ToyArtError } from "../mod.ts";
import { memoryContent, portalEntry, testLevel } from "./testing/memory_content.ts";

const ROUTE_TICKS = 120;
const LOAD_DELAY_MS = 40;

/** A started Game on `level.start` whose Player runs along +X into a portal to `target`. */
async function routeGame(target = "level.next"): Promise<HeadlessGame> {
  const content = await memoryContent([
    testLevel("start", 0, [
      portalEntry("portal", 4, { level: target, transition: "cut", spawnPoint: "door" }),
    ]),
    testLevel("next", -8, [{
      id: "spawn-door",
      transform: { position: { x: -6, y: 0.5, z: 0 } },
      spawnPoint: { name: "door" },
    }]),
    { id: "level.broken", text: "{ not json" },
  ]);
  const game = createGame({ headless: true, assets: content.assets, level: "level.start" });
  await game.start();
  content.delayMs = LOAD_DELAY_MS;
  game.input.setAxis("move", { x: 1, y: 0 }, { ticks: ROUTE_TICKS }); // 6 m/s top-down run
  return game;
}

/** Frames of one Tick each (dt a hair above 1/60 s); waits between Frames while Ticks are held. */
async function browserStyleLoop(game: HeadlessGame, ticks: number): Promise<void> {
  let frames = 0;
  while (game.time.tick < ticks) {
    game.advance(1 / 60 + 1e-9);
    if (game.time.holds.length > 0) await new Promise((resolve) => setTimeout(resolve, 5));
    assert(++frames < 10_000, "the loop never finished");
  }
}

Deno.test("a portal route gives the same Ticks, Level and State Hash as a browser-style loop", async () => {
  const stepped = await routeGame();
  const looped = await routeGame();
  try {
    await stepped.stepAsync(ROUTE_TICKS);
    await browserStyleLoop(looped, ROUTE_TICKS);
    for (const game of [stepped, looped]) {
      assertEquals(game.time.tick, ROUTE_TICKS);
      assertEquals(game.world.resource("level").current, "next");
      assertEquals(game.world.resource("level").currentId, "level.next");
    }
    assertEquals(stepped.stateHash(), looped.stateHash());
  } finally {
    stepped.stop();
    looped.stop();
  }
});

Deno.test("stepAsync rejects with the load error of a Level that fails; the current Level stays", async () => {
  const game = await routeGame("level.broken");
  try {
    const error = await assertRejects(() => game.stepAsync(ROUTE_TICKS), ToyArtError);
    assert(isToyArtError(error, "TAE7003"), `${error.code}: ${error.message}`);
    const level = game.world.resource("level");
    assertEquals(level.current, "start");
    assertEquals(game.time.holds, []);
    await game.stepAsync(1); // Ticks run again
  } finally {
    game.stop();
  }
});

Deno.test("stepAsync(0) runs the frame phases only; invalid counts throw TAE1104", async () => {
  const game = await routeGame();
  try {
    await game.stepAsync(0);
    assertEquals(game.time.tick, 0);
    const error = await assertRejects(() => game.stepAsync(-1), ToyArtError);
    assert(isToyArtError(error, "TAE1104"), error.message);
  } finally {
    game.stop();
  }
});
