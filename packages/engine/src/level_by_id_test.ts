/**
 * Levels by Asset ID through the Game (WLD-02, AST-12, D10, M04 §6.6, §14.1, §17.3): `start()` loads
 * `options.level` given as an Asset ID; `game.loadLevel(id)` holds Ticks while the Level's Assets
 * load (`time.holds` shows `level:<id>`), `step()` throws TAE7305 meanwhile, progress reaches 100 %;
 * the switch Tick of a request made inside a Tick is the same with a 0 ms and a 300 ms artificial
 * load delay (so is the State Hash); a hostile Level document is rejected without touching
 * `Object.prototype`.
 *
 * @module
 */

import { assert, assertEquals, assertRejects, assertThrows } from "@std/assert";
import {
  createGame,
  definePlugin,
  defineSystem,
  type HeadlessGame,
  isToyArtError,
  type LoadProgress,
  type Plugin,
  ToyArtError,
} from "../mod.ts";
import { memoryContent, testLevel } from "./testing/memory_content.ts";

const SPAWN_DOOR = {
  id: "spawn-door",
  transform: { position: { x: 3, y: 0.5, z: 0 } },
  spawnPoint: { name: "door" },
};

/** Content with `level.start` and `level.next` (Player at x = 0, a Spawn Point "door" at x = 3). */
function levels() {
  return memoryContent([testLevel("start", 0), testLevel("next", 0, [SPAWN_DOOR])]);
}

/** A started headless Game on `level.start` over the content, with extra Plugins. */
async function startedGame(
  content: Awaited<ReturnType<typeof levels>>,
  plugins: readonly Plugin[] = [],
): Promise<HeadlessGame> {
  const game = createGame({
    headless: true,
    assets: content.assets,
    level: "level.start",
    plugins,
  });
  await game.start();
  return game;
}

Deno.test("start() loads options.level given as an Asset ID", async () => {
  const content = await levels();
  const game = await startedGame(content);
  try {
    const level = game.world.resource("level");
    assertEquals(level.current, "start");
    assertEquals(level.currentId, "level.start");
    assertEquals(game.world.resource("stableIds").get("player") !== undefined, true);
  } finally {
    game.stop();
  }
});

Deno.test("loadLevel(id) holds Ticks while loading: holds, TAE7305 from step(), progress to 100 %", async () => {
  const content = await levels();
  const game = await startedGame(content);
  try {
    content.delayMs = 30;
    const progress: LoadProgress[] = [];
    const loaded = game.loadLevel("level.next", {
      spawnPoint: "door",
      onProgress: (report) => progress.push(report),
    });
    const level = game.world.resource("level");
    assertEquals(level.phase, "loading");
    assertEquals(level.pending, "level.next");
    assertEquals(game.time.holds, ["level:level.next"]);
    const tick = game.time.tick;
    const error = assertThrows(() => game.step(1), ToyArtError);
    assert(isToyArtError(error, "TAE7305"), error.message);
    assertEquals(game.time.tick, tick, "no Tick ran");

    await loaded;
    assertEquals(game.time.holds, []);
    assertEquals(level.current, "next");
    assertEquals(level.phase, "idle");
    assert(progress.length > 0, "progress was reported");
    assertEquals(progress.at(-1)!.fraction, 1);
    const player = game.world.get(game.world.resource("stableIds").get("player")!)!;
    assertEquals(player.transform?.position.x, 3, "placed at the Spawn Point door");
    game.step(1); // Ticks run again
  } finally {
    game.stop();
  }
});

/** A Plugin that requests `level.next` inside the Tick `at` and records the Tick it became live. */
function requestPlugin(at: number, seen: { tick: number | null }): Plugin {
  return definePlugin({
    name: "levelByIdTest",
    systems: {
      requestNext: defineSystem({
        phase: "tick",
        doc: "Requests level.next at a fixed Tick.",
        run(world, { time }) {
          if (time.tick === at) world.resource("level").request("level.next");
        },
      }),
      noteSwitch: defineSystem({
        phase: "postTick",
        doc: "Records the first Tick that ran in level.next.",
        run(world, { time }) {
          if (seen.tick === null && world.resource("level").current === "next") {
            seen.tick = time.tick;
          }
        },
      }),
    },
  });
}

Deno.test("D10: the switch Tick and the State Hash do not depend on the load delay", async () => {
  const results: { tick: number | null; hash: number }[] = [];
  for (const delayMs of [0, 300]) {
    const content = await levels();
    const seen = { tick: null as number | null };
    const game = await startedGame(content, [requestPlugin(30, seen)]);
    try {
      content.delayMs = delayMs;
      await game.stepAsync(60);
      assertEquals(game.time.tick, 60, "stepAsync ran exactly 60 Ticks");
      assertEquals(game.world.resource("level").current, "next");
      results.push({ tick: seen.tick, hash: game.stateHash() });
    } finally {
      game.stop();
    }
  }
  assertEquals(results[0], results[1]);
  assert(results[0].tick !== null && results[0].tick > 30, `switched at ${results[0].tick}`);
});

Deno.test("loadLevel(document) validates it: a hostile document rejects and Object.prototype stays clean", async () => {
  const content = await levels();
  const game = await startedGame(content);
  try {
    const hostile = JSON.parse(
      '{"type":"level","formatVersion":2,"id":"level.bad","name":"bad","componentVersions":{},' +
        '"entities":[],"settings":{"__proto__":{"w":7}}}',
    );
    const error = await assertRejects(() => game.loadLevel(hostile), ToyArtError);
    assert(isToyArtError(error, "TAE7201") || isToyArtError(error, "TAE7208"), error.message);
    assertEquals(({} as Record<string, unknown>).w, undefined);
    assertEquals(game.world.resource("level").current, "start", "the current Level stays");
    game.step(1);
  } finally {
    game.stop();
  }
});
