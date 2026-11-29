/**
 * LevelControl timing (WLD-02, WLD-14, D10, M04 §6.6): fades counted in Ticks, Tick holds while a
 * Level's Assets load (the switch Tick does not depend on load time), the sync path for loaded
 * Levels, TAE7309 for a replaced request, TAE7310 before the Simulation exists, and a failed resolve
 * that fades back in and keeps the current Level.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import {
  captureLogs,
  createGame,
  defineLevel,
  definePlugin,
  defineSystem,
  type HeadlessGame,
  isToyArtError,
  type LevelSource,
  type LevelTransition,
  type World,
} from "@toyart/engine";
import { levelGame, yardLevel } from "./level_test_support.ts";

/** A Plugin whose System requests `level` once, inside the Tick `atTick`. */
function requester(atTick: number, level: () => LevelSource, transition?: LevelTransition) {
  return definePlugin({
    name: "requester",
    systems: {
      request: defineSystem({
        run(world, { time }) {
          if (time.tick === atTick) {
            world.resource("level").request(
              level(),
              transition === undefined ? {} : { transition },
            );
          }
        },
      }),
    },
  });
}

/** Runs Frames like the browser loop (1/60 s each), yielding to the event loop between Frames. */
async function runFrames(game: HeadlessGame, frames: number): Promise<void> {
  for (let i = 0; i < frames; i++) {
    game.advance(1 / 60);
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}

const codeA = defineLevel({ name: "codeA", entities: [{ name: { value: "a" }, transform: {} }] });
const codeB = defineLevel({ name: "codeB", entities: [{ name: { value: "b" }, transform: {} }] });

Deno.test("a fade runs ceil(durationS * tickRate) Ticks out, switches, and as many in", async () => {
  const game = createGame({
    headless: true,
    level: codeA,
    plugins: [requester(5, () => codeB, { kind: "fade", durationS: 0.1 })],
  });
  await game.start();
  try {
    const level = game.world.resource("level");
    const ticks = Math.ceil(0.1 * game.world.resource("time").tickRate);
    const trace: string[] = [];
    for (let i = 0; i < 6 + 2 * ticks; i++) {
      game.step(1);
      trace.push(`${level.phase}:${level.current}:${level.fade.toFixed(2)}`);
    }
    // Tick 5 requests; fade-out Ticks 6..5+N; the switch follows Tick 5+N; fade-in N Ticks.
    assertEquals(trace[5], "fadingOut:codeA:0.00");
    assertEquals(trace[5 + ticks - 1], `fadingOut:codeA:${((ticks - 1) / ticks).toFixed(2)}`);
    assertEquals(trace[5 + ticks], "fadingIn:codeB:1.00");
    assertEquals(trace[5 + 2 * ticks], "idle:codeB:0.00");
  } finally {
    game.stop();
  }
});

/** The Tick a document Level switched at (its Level Script records it), with `delayMs` per fetch. */
async function switchTickWithDelay(delayMs: number): Promise<{ tick: number; holds: string[] }> {
  let switchedAt = -1;
  const holds: string[] = [];
  const { game, content } = await levelGame([yardLevel({ script: "recordTick" })], {
    level: codeA,
    plugins: [requester(3, () => "level.yard")],
    levelScripts: {
      recordTick: (world: World) => {
        switchedAt = world.resource("time").tick;
      },
    },
  });
  content.delayMs = delayMs;
  try {
    const level = game.world.resource("level") as unknown as { isHoldingTicks: boolean };
    for (let i = 0; i < 200 && switchedAt < 0; i++) {
      await runFrames(game, 1);
      if (level.isHoldingTicks) holds.push(...game.world.resource("time").holds);
    }
    await runFrames(game, 3);
    return { tick: switchedAt, holds: [...new Set(holds)] };
  } finally {
    game.stop();
  }
}

Deno.test("Ticks hold while a Level loads: the switch Tick is equal with 0 ms and 40 ms loads", async () => {
  const fast = await switchTickWithDelay(0);
  const slow = await switchTickWithDelay(40);
  assertEquals(fast.tick, slow.tick);
  assert(fast.tick > 0);
  assertEquals(slow.holds, ["level:level.yard"]);
});

Deno.test("a cut to a Level whose Assets are loaded switches at once (no hold)", async () => {
  const { game } = await levelGame([yardLevel()]);
  try {
    await game.loadLevel("level.yard");
    const level = game.world.resource("level");
    level.request("level.yard");
    assertEquals(level.phase, "idle");
    assertEquals(level.pending, null);
    assertEquals(game.world.resource("time").holds, []);
  } finally {
    game.stop();
  }
});

Deno.test("a second request before the switch logs TAE7309 and the last one wins", async () => {
  const game = createGame({ headless: true, level: codeA });
  await game.start();
  try {
    const logs = captureLogs();
    const level = game.world.resource("level");
    level.request(codeB);
    level.request(codeA);
    logs.dispose();
    assert(logs.records.some((record) => record.code === "TAE7309"));
    game.step(1);
    assertEquals(level.current, "codeA");
  } finally {
    game.stop();
  }
});

Deno.test("level.request from a Plugin's setup throws TAE7310", () => {
  let error: unknown;
  createGame({
    headless: true,
    plugins: [definePlugin({
      name: "early",
      setup(world) {
        error = assertThrows(() => world.resource("level").request("level.yard"));
      },
    })],
  });
  assert(isToyArtError(error, "TAE7310"));
});

Deno.test("a failed resolve during a fade rejects ready, fades back in and keeps the Level", async () => {
  const { game } = await levelGame([yardLevel()], { level: codeA });
  try {
    const logs = captureLogs();
    const level = game.world.resource("level");
    level.request("level.unknown", { transition: { kind: "fade", durationS: 0.05 } });
    const failed = level.ready.then(() => null, (error) => error);
    for (let i = 0; i < 20; i++) {
      game.step(1);
      await Promise.resolve();
    }
    logs.dispose();
    assert(isToyArtError(await failed, "TAE7302"));
    assertEquals([level.current, level.phase, level.fade], ["codeA", "idle", 0]);
    assertEquals(game.world.resource("time").holds, []);
  } finally {
    game.stop();
  }
});
